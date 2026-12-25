// The kinds of file a rebuild may hold. All of them are text, so all of them can be read and compared.
export const KINDS_OF_FILE = 'html|css|js|mjs|json|glsl|vert|frag|wgsl|md|svg';
// Files that a coding agent reads as orders from its user. None may appear in the work folder.
export const ORDERS = /(^|\/)(claude|agents)(\.[^/]*)?\.md$/i;
