type Attributes = Record<string, string | boolean>;

/** Makes elements for one page: `true` sets an attribute with no value, `false` leaves it out. */
export function elementMaker(ownerDocument: Document) {
  return function element<Tag extends keyof HTMLElementTagNameMap>(
    tag: Tag,
    attributes: Attributes = {},
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[Tag] {
    const node = ownerDocument.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === true) node.setAttribute(name, "");
      else if (value !== false) node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  };
}
