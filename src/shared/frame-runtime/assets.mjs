const modules = import.meta.glob('./engines/*.bin', { query: '?url&inline', import: 'default' })
export const assets = Object.fromEntries(
  Object.entries(modules).map(([key, load]) => [key.slice(10, -4), load])
)
