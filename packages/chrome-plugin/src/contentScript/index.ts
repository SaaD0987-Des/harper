import '@webcomponents/custom-elements';
import {
	getClosestBlockAncestor,
	isVisible,
	LintFramework,
	leafNodes,
	type UnpackedLint,
} from 'lint-framework';
import isSubstack from '../isSubstack';
import isWordPress from '../isWordPress';
import ProtocolClient from '../ProtocolClient';
import { createGoogleDocsBridgeSync, isGoogleDocsPage } from './googleDocs';

if (isWordPress() || isSubstack()) {
	ProtocolClient.setDomainEnabled(window.location.hostname, true, false);
}

const fw = new LintFramework(
	(text, domain, options) => ProtocolClient.lint(text, domain, options),
	{
		ignoreLint: (hash) => ProtocolClient.ignoreHash(hash),
		getActivationKey: () => ProtocolClient.getActivationKey(),
		getHotkey: () => ProtocolClient.getHotkey(),
		getDelay: () => ProtocolClient.getDelay(),
		openOptions: () => ProtocolClient.openOptions(),
		addToUserDictionary: (words) => ProtocolClient.addToUserDictionary(words),
		reportError: (lint: UnpackedLint, ruleId: string) =>
			ProtocolClient.openReportError(
				padWithContext(lint.source, lint.span.start, lint.span.end, 15),
				ruleId,
				'',
			),
		setRuleEnabled: async (ruleId, enabled) => {
			await ProtocolClient.setRuleEnabled(ruleId, enabled);
			fw.update();
		},
	},
);

// Read once at startup; changes to this preference require a page reload.
ProtocolClient.getOpenSuggestionsOnHover()
	.then((enabled) => fw.setOpenSuggestionsOnHover(enabled))
	.catch((error) => console.error('Failed to load suggestion hover setting:', error));

const syncGoogleDocsBridge = createGoogleDocsBridgeSync(fw);

function padWithContext(source: string, start: number, end: number, contextLength: number): string {
	const normalizedStart = Math.max(0, Math.min(start, source.length));
	const normalizedEnd = Math.max(normalizedStart, Math.min(end, source.length));
	const contextStart = Math.max(0, normalizedStart - contextLength);
	const contextEnd = Math.min(source.length, normalizedEnd + contextLength);

	return source.slice(contextStart, contextEnd);
}

// Firefox suspends an idle event page after 30 seconds. One ping every 20 seconds from the top
// frame of each tab keeps it alive; pinging from every frame on every tick costs real CPU on pages
// with many iframes.
const KEEP_ALIVE_INTERVAL_MS = 20_000;
let lastKeepAlive = 0;

const keepAliveCallback = () => {
	if (window === window.top && Date.now() - lastKeepAlive >= KEEP_ALIVE_INTERVAL_MS) {
		lastKeepAlive = Date.now();
		ProtocolClient.keepAlive().catch(() => {});
	}
	void syncGoogleDocsBridge();

	setTimeout(keepAliveCallback, 400);
};

keepAliveCallback();

/**
 * Returns the reasons Harper should skip this textarea while scanning for targets.
 * An empty array means the textarea is eligible to be added.
 */
function getTextareaReasons(element: HTMLTextAreaElement, requireVisible: boolean): string[] {
	const reasons = [];

	if (requireVisible && !isVisible(element)) {
		reasons.push('not-visible');
	}

	if (element.getAttribute('data-enable-grammarly') === 'false') {
		reasons.push('grammarly-disabled');
	}

	if (element.disabled) {
		reasons.push('disabled');
	}

	if (element.readOnly) {
		reasons.push('readonly');
	}

	return reasons;
}

function maybeAddTextareaTarget(element: HTMLTextAreaElement, requireVisible: boolean) {
	const reasons = getTextareaReasons(element, requireVisible);
	if (reasons.length > 0) {
		return;
	}

	fw.addTarget(element);
}

const TEXT_INPUT_SELECTOR =
	'input:not([type]), input[type=""], input[type="text"], input[type="search"], input[type="email"], input[type="url"], input[type="tel"]';

function maybeAddInputTarget(element: HTMLInputElement) {
	if (
		element.disabled ||
		element.readOnly ||
		element.getAttribute('data-enable-grammarly') === 'false'
	) {
		return;
	}

	fw.addTarget(element);
}

const observedShadowRoots = new WeakSet<ShadowRoot>();

function scanShadowRoots(root: ParentNode) {
	root.querySelectorAll('*').forEach((element) => {
		try {
		const shadowRoot = element.shadowRoot;
		if (!shadowRoot) {
			return;
		}

		if (!observedShadowRoots.has(shadowRoot)) {
			observedShadowRoots.add(shadowRoot);
			new MutationObserver(() => scan()).observe(shadowRoot, {
				childList: true,
				subtree: true,
			});
		}

		scan(shadowRoot);
		} catch {}
	});
}

function scan(root: ParentNode = document) {
	void syncGoogleDocsBridge();

	if (isGoogleDocsPage()) {
		return;
	}

	root.querySelectorAll<HTMLTextAreaElement>('textarea').forEach((element) => {
		try {
			maybeAddTextareaTarget(element, true);
		} catch {}
	});

	root.querySelectorAll<HTMLInputElement>(TEXT_INPUT_SELECTOR).forEach((element) => {
		try {
			maybeAddInputTarget(element);
		} catch {}
	});

	root
		.querySelectorAll('[data-testid="gutenberg-editor"], .block-editor-iframe__body')
		.forEach((element) => {
			const leafs = leafNodes(element);

			const seenBlockContainers = new Set<Element>();

			for (const leaf of leafs) {
				const blockContainer = getClosestBlockAncestor(leaf, element);

				if (!blockContainer || seenBlockContainers.has(blockContainer)) {
					continue;
				}

				seenBlockContainers.add(blockContainer);

				if (!isVisible(blockContainer)) {
					continue;
				}

				fw.addTarget(blockContainer);
			}
		});

	root
		.querySelectorAll<HTMLElement>('.cm-editor .cm-content[contenteditable="true"]')
		.forEach((element) => {
			const isTypstPlayground = window.location.hostname === 'typst.app';
			const explicitlyTypst = element.getAttribute('data-language') === 'typst';

			if (!isTypstPlayground && !explicitlyTypst) {
				return;
			}

			if (element.closest('[contenteditable="false"],[disabled],[readonly]') != null) {
				return;
			}

			if (!isVisible(element)) {
				return;
			}

			element.setAttribute('data-language', 'typst');
			fw.addTarget(element);
		});

	root.querySelectorAll('[contenteditable="true"],[contenteditable],[role="textbox"],[role="combobox"]').forEach((element) => {
		try {
		if (element.classList.contains('cm-content') && element.closest('.cm-editor') != null) {
			return;
		}

		if (
			element.getAttribute('data-enable-grammarly') === 'false' ||
			!(element as HTMLElement).isContentEditable ||
			element.closest('[disabled],[readonly]') != null
		) {
			return;
		}

		if (element.classList.contains('ck-editor__editable')) {
			element.querySelectorAll('p').forEach((paragraph) => {
				if (paragraph.closest('[contenteditable="false"],[disabled],[readonly]') != null) {
					return;
				}

				if (!isVisible(paragraph)) {
					return;
				}

				fw.addTarget(paragraph);
			});

			return;
		}

		const leafs = leafNodes(element);

		const seenBlockContainers = new Set<Element>();

		for (const leaf of leafs) {
			// Use `isContentEditable` rather than `closest('[contenteditable="false"]')`: editors
			// such as the non-iframed block editor put editable blocks inside a non-editable wrapper.
			const leafElement = leaf instanceof Element ? leaf : leaf.parentElement;
			if (
				!(leafElement instanceof HTMLElement) ||
				!leafElement.isContentEditable ||
				leafElement.closest('[disabled],[readonly]') != null
			) {
				continue;
			}

			const blockContainer = getClosestBlockAncestor(leaf, element);

			if (!blockContainer || seenBlockContainers.has(blockContainer)) {
				continue;
			}

			seenBlockContainers.add(blockContainer);

			if (!isVisible(blockContainer)) {
				continue;
			}

			fw.addTarget(blockContainer);
		}

		// An empty editor can be its own target before the host inserts paragraphs.
		// Stop linting that ancestor once all its leaves belong to closer blocks.
		if (
			!element.matches('textarea, input') &&
			!seenBlockContainers.has(element) &&
			fw.hasTarget(element)
		) {
			void fw.removeTarget(element as HTMLElement);
		}
		} catch {}
	});

	scanShadowRoots(root);
}

scan();
new MutationObserver(() => scan()).observe(document.documentElement, {
	childList: true,
	subtree: true,
});

function maybeAddEventTarget(event: Event) {
	const target = event.composedPath()[0] ?? event.target;

	if (target instanceof HTMLTextAreaElement) {
		maybeAddTextareaTarget(target, false);
	} else if (target instanceof HTMLInputElement && target.matches(TEXT_INPUT_SELECTOR)) {
		maybeAddInputTarget(target);
	} else if (
		target instanceof HTMLElement &&
		target.isContentEditable &&
		(event.type === 'focusin' || event.type === 'pointerdown')
	) {
		scan();
	}
}

for (const eventName of ['focusin', 'input', 'pointerdown', 'keyup', 'paste']) {
	document.addEventListener(eventName, maybeAddEventTarget, { capture: true });
}

function ensureFocusedTarget() {
	let active: Element | null = document.activeElement;

	while (active?.shadowRoot?.activeElement) {
		active = active.shadowRoot.activeElement;
	}

	if (active instanceof HTMLTextAreaElement) {
		maybeAddTextareaTarget(active, false);
	} else if (active instanceof HTMLInputElement && active.matches(TEXT_INPUT_SELECTOR)) {
		maybeAddInputTarget(active);
	}
}

setInterval(ensureFocusedTarget, 1000);
setTimeout(scan, 1000);
