export const getAppPath = (path) => {
  const basePath = import.meta.env.BASE_URL.replace(/\/+$/, '')
  const routePath = `/${String(path).replace(/^\/+/, '')}`
  return `${basePath}${routePath}`
}
