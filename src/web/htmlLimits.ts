export const EXTRACTION_LIMITS = {
  bytes: 5 * 1024 * 1024,
  depth: 128,
  nodes: 100_000,
  timeoutMs: 10_000,
  oldSpaceMb: 256,
} as const;

// Check the decoded UTF-8 size before copying a page into a worker.
export function checkHtmlBytes(input: string) {
  if (Buffer.byteLength(input, 'utf8') > EXTRACTION_LIMITS.bytes)
    throw Error('HTML byte limit exceeded');
}

interface TreeNode {
  readonly childNodes: ArrayLike<TreeNode>;
}

// Both parsers expose childNodes. Exclude the synthetic document root.
// Walk iteratively so the validator never recurses through untrusted markup.
export function checkHtmlTree(root: TreeNode) {
  let count = 0;
  const stack = [{ node: root, depth: 0 }];
  while (stack.length) {
    const entry = stack.pop();
    if (!entry) break;
    const children = entry.node.childNodes;
    count += children.length;
    if (count > EXTRACTION_LIMITS.nodes) throw Error('HTML node limit exceeded');
    if (children.length && entry.depth >= EXTRACTION_LIMITS.depth)
      throw Error('HTML depth limit exceeded');
    for (const child of Array.from(children)) stack.push({ node: child, depth: entry.depth + 1 });
  }
}
