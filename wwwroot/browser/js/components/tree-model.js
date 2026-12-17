function firstFile(node) {
  for (const child of node.children) {
    const found = child.file ?? firstFile(child);
    if (found) return found;
  }
  return void 0;
}
function buildTree(files) {
  const root = { name: "", path: "", children: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    let node = root;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const isFile = i === parts.length - 1;
      let child = node.children.find((c) => c.path === path);
      if (!child) {
        child = isFile ? { name, path, children: [], file } : { name, path, children: [] };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (node) => {
    node.children.sort((a, b) => Number(Boolean(a.file)) - Number(Boolean(b.file)) || a.name.localeCompare(b.name));
    node.children.forEach(sort);
  };
  sort(root);
  return root;
}
export {
  buildTree,
  firstFile
};
