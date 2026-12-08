/** Focus a heading now, or as soon as it mounts: the record page loads lazily after the record opens. */
export function headingFocus<T extends { focus(): void }>(heading: { current: T | null }) {
  let pending = false;
  return {
    request() {
      pending = !heading.current;
      heading.current?.focus();
    },
    mounted(node: T | null) {
      heading.current = node;
      if (!node || !pending) return;
      pending = false;
      node.focus();
    },
  };
}
