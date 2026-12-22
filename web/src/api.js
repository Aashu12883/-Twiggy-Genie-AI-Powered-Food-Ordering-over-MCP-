// Small fetch helpers. The JWT lives in localStorage and is sent as a bearer token.
const TOKEN_KEY = 'twiggy_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) window.dispatchEvent(new Event('twiggy:logout'));
    throw new ApiError(data.error?.code || 'ERROR', data.error?.message || res.statusText, res.status);
  }
  return data;
}

/**
 * Reads a Server-Sent Events response from fetch() (EventSource can't send an Authorization header).
 * Calls onEvent(parsedData) for each `data:` line. Resolves when the stream ends.
 */
export async function streamSse(path, { method = 'GET', body, onEvent, signal }) {
  const res = await fetch(path, {
    method,
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error?.code || 'ERROR', data.error?.message || res.statusText, res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
      if (dataLine) onEvent(JSON.parse(dataLine.slice(6)));
    }
  }
}

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
export const DIETS = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'jain', label: 'Jain' },
  { value: 'nonveg', label: 'Non-vegetarian' },
];
export const ALLERGENS = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
