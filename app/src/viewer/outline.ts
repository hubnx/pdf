import type { LoadedPdfDocument, PdfOutlineNode } from "../document/pdf-loader.ts";
import { validateExternalLinkUrl } from "./links.ts";

export interface ResolvedOutlineItem {
  id: string;
  title: string;
  pageNumber: number | null;
  externalUrl: string | null;
  children: readonly ResolvedOutlineItem[];
}

async function resolveOutlineNodes(
  document: LoadedPdfDocument,
  nodes: readonly PdfOutlineNode[],
  prefix: string,
): Promise<readonly ResolvedOutlineItem[]> {
  const items: ResolvedOutlineItem[] = [];
  for (const [index, node] of nodes.entries()) {
    const id = prefix ? `${prefix}-${index}` : `outline-${index}`;
    const rawPage = node.destination == null
      ? null
      : await document.resolveDestinationPageNumber(node.destination).catch(() => null);
    const pageNumber =
      rawPage !== null && Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= document.pageCount
        ? rawPage
        : null;
    items.push({
      id,
      title: node.title,
      pageNumber,
      externalUrl: node.url ? validateExternalLinkUrl(node.url) : null,
      children: await resolveOutlineNodes(document, node.items, id),
    });
  }
  return items;
}

export async function loadDocumentOutline(options: {
  document: LoadedPdfDocument;
}): Promise<readonly ResolvedOutlineItem[]> {
  return resolveOutlineNodes(options.document, await options.document.getOutline(), "");
}

interface OutlineNodeView {
  item: ResolvedOutlineItem;
  element: HTMLLIElement;
  group: HTMLUListElement | null;
  parent: OutlineNodeView | null;
  children: OutlineNodeView[];
}

export function renderOutlineTree(options: {
  container: HTMLElement;
  items: readonly ResolvedOutlineItem[];
  onSelectPage: (pageNumber: number) => void;
  onOpenExternalUrl?: (url: string) => void;
}): { destroy(): void } {
  const { container, items, onSelectPage, onOpenExternalUrl } = options;
  const dom = container.ownerDocument;
  const tree = dom.createElement("ul");
  tree.setAttribute("role", "tree");
  tree.setAttribute("aria-label", "Document outline");

  const elementToNode = new Map<HTMLElement, OutlineNodeView>();
  let focusedNode: OutlineNodeView | null = null;
  let selectedNode: OutlineNodeView | null = null;

  function buildNodes(
    list: readonly ResolvedOutlineItem[],
    parentElement: HTMLUListElement,
    parent: OutlineNodeView | null,
  ): OutlineNodeView[] {
    return list.map((item) => {
      const element = dom.createElement("li");
      element.setAttribute("role", "treeitem");
      element.setAttribute("aria-selected", "false");
      element.dataset.outlineId = item.id;
      element.tabIndex = focusedNode === null ? 0 : -1;

      const label = dom.createElement("span");
      label.textContent = item.title;
      element.append(label);

      const view: OutlineNodeView = { item, element, group: null, parent, children: [] };
      if (focusedNode === null) focusedNode = view;

      if (item.children.length > 0) {
        element.setAttribute("aria-expanded", "false");
        const group = dom.createElement("ul");
        group.setAttribute("role", "group");
        group.hidden = true;
        view.group = group;
        view.children = buildNodes(item.children, group, view);
        element.append(group);
      }

      elementToNode.set(element, view);
      parentElement.append(element);
      return view;
    });
  }

  const rootNodes = buildNodes(items, tree, null);
  container.replaceChildren(tree);

  const isExpanded = (node: OutlineNodeView) => node.group !== null && !node.group.hidden;

  function visibleNodes(): OutlineNodeView[] {
    const visible: OutlineNodeView[] = [];
    const visit = (nodes: readonly OutlineNodeView[]) => {
      for (const node of nodes) {
        visible.push(node);
        if (isExpanded(node)) visit(node.children);
      }
    };
    visit(rootNodes);
    return visible;
  }

  function focusNode(next: OutlineNodeView) {
    if (focusedNode) focusedNode.element.tabIndex = -1;
    focusedNode = next;
    next.element.tabIndex = 0;
    next.element.focus();
  }

  function setExpanded(node: OutlineNodeView, expanded: boolean) {
    if (!node.group) return;
    node.element.setAttribute("aria-expanded", String(expanded));
    node.group.hidden = !expanded;
  }

  function activateNode(node: OutlineNodeView) {
    if (selectedNode) selectedNode.element.setAttribute("aria-selected", "false");
    selectedNode = node;
    node.element.setAttribute("aria-selected", "true");
    if (node.item.pageNumber !== null) onSelectPage(node.item.pageNumber);
    else if (node.item.externalUrl !== null) onOpenExternalUrl?.(node.item.externalUrl);
    else if (node.children.length > 0) setExpanded(node, !isExpanded(node));
  }

  function nodeFromTarget(target: EventTarget | null): OutlineNodeView | null {
    const ElementConstructor = dom.defaultView?.Element ?? globalThis.Element;
    if (!(target instanceof ElementConstructor)) return null;
    const itemElement = target.closest<HTMLElement>('[role="treeitem"]');
    return itemElement ? (elementToNode.get(itemElement) ?? null) : null;
  }

  function handleKeyDown(event: KeyboardEvent) {
    const node = nodeFromTarget(event.target) ?? focusedNode;
    if (!node || !["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Enter", " "].includes(event.key)) return;
    event.preventDefault();

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const visible = visibleNodes();
      const target = visible[visible.indexOf(node) + (event.key === "ArrowDown" ? 1 : -1)];
      if (target) focusNode(target);
    } else if (event.key === "ArrowRight") {
      if (node.children.length === 0) return;
      if (!isExpanded(node)) setExpanded(node, true);
      else if (node.children[0]) focusNode(node.children[0]);
    } else if (event.key === "ArrowLeft") {
      if (isExpanded(node)) setExpanded(node, false);
      else if (node.parent) focusNode(node.parent);
    } else {
      activateNode(node);
    }
  }

  function handleClick(event: MouseEvent) {
    const node = nodeFromTarget(event.target);
    if (!node) return;
    focusNode(node);
    activateNode(node);
  }

  tree.addEventListener("keydown", handleKeyDown);
  tree.addEventListener("click", handleClick);

  return {
    destroy() {
      tree.removeEventListener("keydown", handleKeyDown);
      tree.removeEventListener("click", handleClick);
      tree.remove();
    },
  };
}
