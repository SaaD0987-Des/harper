const RELEASE_ZIP_URL =
	'https://github.com/SaaD0987-Des/harper/releases/download/latest/harper-ardia-extension.zip';
const VERSION_URLS = [
	'https://raw.githubusercontent.com/SaaD0987-Des/harper/master/packages/chrome-plugin/package.json',
	'https://cdn.jsdelivr.net/gh/SaaD0987-Des/harper@master/packages/chrome-plugin/package.json',
];

export type UpdateStatus = {
	currentVersion: string;
	latestVersion: string | null;
	updateAvailable: boolean;
};

function isNewerVersion(candidate: string, current: string): boolean {
	const candidateParts = candidate.split('.').map((part) => Number.parseInt(part, 10) || 0);
	const currentParts = current.split('.').map((part) => Number.parseInt(part, 10) || 0);
	for (let i = 0; i < Math.max(candidateParts.length, currentParts.length); i++) {
		if ((candidateParts[i] ?? 0) !== (currentParts[i] ?? 0)) {
			return (candidateParts[i] ?? 0) > (currentParts[i] ?? 0);
		}
	}
	return false;
}

export async function checkForUpdate(): Promise<UpdateStatus> {
	const currentVersion = chrome.runtime.getManifest().version;
	let data: { version?: string } | null = null;
	let lastError: unknown = null;
	for (const url of VERSION_URLS) {
		try {
			const response = await fetch(url, { cache: 'no-store' });
			if (!response.ok) {
				throw new Error(`Version check failed (${response.status})`);
			}
			data = (await response.json()) as { version?: string };
			break;
		} catch (error) {
			lastError = error;
		}
	}
	if (!data) {
		throw lastError instanceof Error ? lastError : new Error('Version check failed.');
	}
	const latestVersion = data.version ?? null;
	return {
		currentVersion,
		latestVersion,
		updateAvailable: latestVersion != null && isNewerVersion(latestVersion, currentVersion),
	};
}

type ZipEntry = {
	name: string;
	method: number;
	compressedSize: number;
	localHeaderOffset: number;
};

function parseZipEntries(buffer: ArrayBuffer): ZipEntry[] {
	const view = new DataView(buffer);
	let eocdOffset = -1;
	for (let i = buffer.byteLength - 22; i >= 0; i--) {
		if (view.getUint32(i, true) === 0x06054b50) {
			eocdOffset = i;
			break;
		}
	}
	if (eocdOffset < 0) {
		throw new Error('Downloaded update is not a valid zip file.');
	}
	const entryCount = view.getUint16(eocdOffset + 10, true);
	let offset = view.getUint32(eocdOffset + 16, true);
	const decoder = new TextDecoder();
	const entries: ZipEntry[] = [];
	for (let i = 0; i < entryCount; i++) {
		if (view.getUint32(offset, true) !== 0x02014b50) {
			throw new Error('Downloaded update zip is corrupted.');
		}
		const method = view.getUint16(offset + 10, true);
		const compressedSize = view.getUint32(offset + 20, true);
		const nameLength = view.getUint16(offset + 28, true);
		const extraLength = view.getUint16(offset + 30, true);
		const commentLength = view.getUint16(offset + 32, true);
		const localHeaderOffset = view.getUint32(offset + 42, true);
		const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameLength));
		entries.push({ name, method, compressedSize, localHeaderOffset });
		offset += 46 + nameLength + extraLength + commentLength;
	}
	return entries;
}

async function extractEntry(buffer: ArrayBuffer, entry: ZipEntry): Promise<Blob> {
	const view = new DataView(buffer);
	const offset = entry.localHeaderOffset;
	if (view.getUint32(offset, true) !== 0x04034b50) {
		throw new Error('Downloaded update zip is corrupted.');
	}
	const nameLength = view.getUint16(offset + 26, true);
	const extraLength = view.getUint16(offset + 28, true);
	const dataStart = offset + 30 + nameLength + extraLength;
	const compressed = buffer.slice(dataStart, dataStart + entry.compressedSize);
	if (entry.method === 0) {
		return new Blob([compressed]);
	}
	if (entry.method === 8) {
		const stream = new Blob([compressed])
			.stream()
			.pipeThrough(new DecompressionStream('deflate-raw'));
		return await new Response(stream).blob();
	}
	throw new Error(`Unsupported zip compression method ${entry.method}.`);
}

function openHandleDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open('harper-update', 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore('handles');
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function loadSavedDirectory(): Promise<FileSystemDirectoryHandle | null> {
	try {
		const db = await openHandleDb();
		return await new Promise((resolve) => {
			const request = db.transaction('handles').objectStore('handles').get('extensionDir');
			request.onsuccess = () => resolve(request.result ?? null);
			request.onerror = () => resolve(null);
		});
	} catch {
		return null;
	}
}

async function saveDirectory(handle: FileSystemDirectoryHandle): Promise<void> {
	try {
		const db = await openHandleDb();
		db.transaction('handles', 'readwrite').objectStore('handles').put(handle, 'extensionDir');
	} catch {}
}

async function pickExtensionDirectory(): Promise<FileSystemDirectoryHandle> {
	const saved = await loadSavedDirectory();
	if (saved) {
		const permission = await saved.requestPermission({ mode: 'readwrite' });
		if (permission === 'granted') {
			return saved;
		}
	}
	const picker = (
		window as unknown as {
			showDirectoryPicker?: (options?: {
				mode?: string;
			}) => Promise<FileSystemDirectoryHandle>;
		}
	).showDirectoryPicker;
	if (!picker) {
		throw new Error('This browser does not support choosing the extension folder.');
	}
	const handle = await picker({ mode: 'readwrite' });
	await saveDirectory(handle);
	return handle;
}

async function writeEntry(
	root: FileSystemDirectoryHandle,
	name: string,
	blob: Blob,
): Promise<void> {
	const parts = name.split('/').filter((part) => part.length > 0 && part !== '.');
	if (parts.some((part) => part === '..')) {
		throw new Error(`Unsafe path in update zip: ${name}`);
	}
	let directory = root;
	for (const part of parts.slice(0, -1)) {
		directory = await directory.getDirectoryHandle(part, { create: true });
	}
	const fileHandle = await directory.getFileHandle(parts[parts.length - 1], { create: true });
	const writable = await fileHandle.createWritable();
	await writable.write(blob);
	await writable.close();
}

export async function downloadAndInstallUpdate(
	onProgress: (message: string) => void,
): Promise<void> {
	onProgress('Downloading the new Harper build from GitHub...');
	const response = await fetch(RELEASE_ZIP_URL, { cache: 'no-store' });
	if (!response.ok) {
		throw new Error(`Update download failed (${response.status}).`);
	}
	const buffer = await response.arrayBuffer();
	const entries = parseZipEntries(buffer).filter((entry) => !entry.name.endsWith('/'));
	if (!entries.some((entry) => entry.name === 'manifest.json')) {
		throw new Error('Downloaded update does not contain manifest.json.');
	}
	onProgress('Choose your Harper extension folder (only needed the first time)...');
	const directory = await pickExtensionDirectory();
	try {
		await directory.getFileHandle('manifest.json');
	} catch {
		throw new Error('That folder is not the Harper extension folder (no manifest.json inside).');
	}
	for (let i = 0; i < entries.length; i++) {
		onProgress(`Installing update... ${i + 1}/${entries.length} files`);
		const blob = await extractEntry(buffer, entries[i]);
		await writeEntry(directory, entries[i].name, blob);
	}
	onProgress('Update installed. Reloading Harper...');
	await chrome.storage.local.remove(['updateAvailable', 'updatePageUrl']);
	await chrome.action.setBadgeText({ text: '' });
	chrome.runtime.reload();
}
