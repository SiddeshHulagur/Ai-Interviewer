const baseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

export function withBase(path = '') {
  if (!path.startsWith('/')) {
    return baseUrl ? `${baseUrl}/${path}` : path;
  }
  return baseUrl ? `${baseUrl}${path}` : path;
}

export async function apiFetch(path, options = {}) {
  const url = withBase(path);
  return fetch(url, options);
}

export function getBaseUrl() {
  return baseUrl;
}
