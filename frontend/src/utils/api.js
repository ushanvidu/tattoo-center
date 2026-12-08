import axios from 'axios';
import { PRODUCTS, CATEGORIES } from '../data/data';
import { searchProducts } from './search';

const BASE = import.meta.env.VITE_API_URL || '/api';

const http = axios.create({ baseURL: BASE });

// Customer/public calls carry the customer token only.
http.interceptors.request.use(config => {
  const userToken = localStorage.getItem('tc_user_token');
  if (userToken) config.headers['Authorization'] = `Bearer ${userToken}`;
  return config;
});

// Admin calls carry the admin token only. Kept as a separate client because
// the two tokens are signed with the same secret — sending a customer token to
// an admin route used to succeed, so the shop owner being logged in as both
// silently decided which privileges applied.
const adminHttp = axios.create({ baseURL: BASE });

adminHttp.interceptors.request.use(config => {
  const adminToken = localStorage.getItem('tc_admin_token');
  if (adminToken) config.headers['Authorization'] = `Bearer ${adminToken}`;
  return config;
});

// ─── User Auth ────────────────────────────────────────────────────────────────

export async function authRegister(payload) {
  const { data } = await http.post('/auth/register', payload);
  return data; // { token, user }
}

export async function authLogin(payload) {
  const { data } = await http.post('/auth/login', payload);
  return data; // { token, user }
}

export async function authMe() {
  const { data } = await http.get('/auth/me');
  return data; // { user }
}

export async function authUpdateProfile(payload) {
  const { data } = await http.patch('/auth/profile', payload);
  return data; // { user }
}

export async function authChangePassword(payload) {
  const { data } = await http.patch('/auth/password', payload);
  return data;
}

// ─── File Upload ─────────────────────────────────────────────────────────────

// Images are NOT sent to the server's /uploads folder: Render's disk is wiped on
// every restart/redeploy, which silently broke every image uploaded that way.
// Instead the image is downscaled in the browser and returned as a data URI,
// which is stored inside the product/category record in MongoDB (the same
// format the rest of the catalogue already uses), so it can't be lost.
const IMG_MAX_SIDE = 1400;

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error('Could not read the file.'));
    fr.readAsDataURL(file);
  });
}

async function imageToDataURL(file) {
  const original = await readAsDataURL(file);
  // SVG is already small and GIFs may be animated — keep them as they are.
  if (/^image\/(svg\+xml|gif)$/.test(file.type)) return original;

  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('That file is not a readable image.'));
    im.src = original;
  });
  const sc = Math.min(1, IMG_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * sc);
  c.height = Math.round(img.naturalHeight * sc);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, c.width, c.height);

  // WebP keeps transparency and is small; browsers that can't encode it
  // (older Safari) hand back PNG, so fall back to JPEG on white instead.
  let out = c.toDataURL('image/webp', 0.85);
  if (!out.startsWith('data:image/webp')) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    out = c.toDataURL('image/jpeg', 0.85);
  }
  // Never make a small file bigger than it was.
  return out.length < original.length ? out : original;
}

export async function uploadFile(file) {
  if (file.type.startsWith('image/')) {
    const url = await imageToDataURL(file);
    return { url, filename: file.name, type: 'image', size: url.length };
  }
  const form = new FormData();
  form.append('file', file);
  const { data } = await adminHttp.post('/upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data; // { url, filename, type, size }
}

// ─── Public ──────────────────────────────────────────────────────────────────

// The shop shows no dashes in its text. Catalogue text is typed in the admin
// panel, so clean it when it is loaded for display. The database is not changed.
// Left alone: ids and links, embedded images, web and email addresses, codes
// such as MHT-500 or USB-C, and `brand` (the shop filter and the admin rename
// tool match brand names exactly).
const RAW_FIELDS = new Set(['_id', 'id', 'brand', 'thumbnail', 'images', 'imageUrl', 'videoUrl', 'link']);
const ADDRESS = /(\S*(?::\/\/|www\.|@)\S*)/;

function cleanText(text) {
  return text.split(ADDRESS).map((part, i) => (i % 2 ? part : part
    .replace(/(\d)\u2013(?=\d)/g, '$1 to ')                          // 5\u201312V
    .replace(/([,.:;!?])[ \t]+[-\u2013\u2014][ \t]+/g, '$1 ')             // already punctuated
    .replace(/(\S)(?:[ \t]+[-\u2013\u2014][ \t]+|\u2014)(?=\S)/g, '$1, ')   // sentence dash
    .replace(/(?<=[A-Za-z]{2})-(?=[A-Za-z]{2})/g, ' ')                // long-lasting
  )).join('');
}

export function plainDashes(value) {
  if (typeof value === 'string') return cleanText(value);
  if (Array.isArray(value)) return value.map(plainDashes);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) =>
      RAW_FIELDS.has(k) ? [k, v] : [cleanText(k), plainDashes(v)]));
  }
  return value;
}

export async function fetchProducts(params = {}) {
  try {
    const { data } = await http.get('/products', { params });
    return plainDashes(data);
  } catch {
    return applyFilters(PRODUCTS, params);
  }
}

// Full single-product record (includes the `images` gallery, which the list
// endpoint above omits to keep listing responses light).
export async function fetchProduct(id) {
  try {
    const { data } = await http.get(`/products/${id}`);
    return plainDashes(data);
  } catch {
    return PRODUCTS.find(p => p.id === id) || null;
  }
}

// `raw` is for the admin editor, so saving doesn't write cleaned text back.
export async function fetchCategories({ raw = false } = {}) {
  try {
    const { data } = await http.get('/categories');
    return raw ? data : plainDashes(data);
  } catch {
    return CATEGORIES;
  }
}

export async function adminUpdateCategoryMedia(id, payload) {
  const { data } = await adminHttp.patch(`/categories/${id}`, payload);
  return data;
}

export async function createBooking(payload) {
  const { data } = await http.post('/bookings', payload);
  return data;
}

export async function createOrder(payload) {
  const { data } = await http.post('/orders', payload);
  return data;
}

// The server prices the order itself; we only say which order to sign for.
export async function getPayhereHash(orderId, currency = 'LKR') {
  const { data } = await http.post('/payment/payhere-hash', { orderId, currency });
  return data; // { hash, merchant_id, sandbox, order_id, amount, currency }
}

// ─── Q&A (legacy admin key path) ─────────────────────────────────────────────


export async function fetchPublicQuestions() {
  const { data } = await http.get('/questions');
  return plainDashes(data);
}

export async function submitQuestion(payload) {
  const { data } = await http.post('/questions', payload);
  return data;
}

export async function fetchAllQuestions() {
  const { data } = await adminHttp.get('/questions/admin');
  return data;
}

export async function answerQuestion(id, answer, isPublic = true) {
  const { data } = await adminHttp.patch(`/questions/${id}/answer`, { answer, public: isPublic });
  return data;
}

export async function deleteQuestion(id) {
  const { data } = await adminHttp.delete(`/questions/${id}`);
  return data;
}

// ─── Admin Auth ───────────────────────────────────────────────────────────────

export async function adminLogin(username, password) {
  const { data } = await http.post('/admin/login', { username, password });
  return data; // { token, username }
}

export async function adminVerify() {
  const { data } = await adminHttp.get('/admin/verify');
  return data; // { valid, username }
}

// ─── Admin: Products ──────────────────────────────────────────────────────────

export async function adminFetchProducts() {
  const { data } = await adminHttp.get('/products', { params: { full: 1 } });
  return data;
}

export async function adminCreateProduct(payload) {
  const { data } = await adminHttp.post('/products', payload);
  return data;
}

export async function adminUpdateProduct(id, payload) {
  const { data } = await adminHttp.patch(`/products/${id}`, payload);
  return data;
}

export async function adminDeleteProduct(id) {
  const { data } = await adminHttp.delete(`/products/${id}`);
  return data;
}

// ─── Admin: Announcements ─────────────────────────────────────────────────────

export async function fetchAnnouncements() {
  try {
    const { data } = await http.get('/announcements');
    return plainDashes(data);
  } catch {
    return [];
  }
}

export async function adminFetchAnnouncements() {
  const { data } = await adminHttp.get('/announcements/all');
  return data;
}

export async function adminCreateAnnouncement(payload) {
  const { data } = await adminHttp.post('/announcements', payload);
  return data;
}

export async function adminUpdateAnnouncement(id, payload) {
  const { data } = await adminHttp.patch(`/announcements/${id}`, payload);
  return data;
}

export async function adminDeleteAnnouncement(id) {
  const { data } = await adminHttp.delete(`/announcements/${id}`);
  return data;
}

// ─── Admin: Orders ────────────────────────────────────────────────────────────

export async function adminFetchOrders() {
  const { data } = await adminHttp.get('/orders');
  return data;
}

export async function adminUpdateOrderStatus(id, status) {
  const { data } = await adminHttp.patch(`/orders/${id}`, { status });
  return data;
}

// ─── Brands ───────────────────────────────────────────────────────────────────

// Derived from the catalogue, so a product saved with a new brand makes that
// brand appear in the shop filter immediately.
export async function fetchBrands() {
  const { data } = await http.get('/products/brands');
  return Array.isArray(data) ? data : [];
}

export async function adminRenameBrand(from, to) {
  const { data } = await adminHttp.patch(`/products/brands/${encodeURIComponent(from)}`, { name: to });
  return data;
}

// ─── Admin: Customers ─────────────────────────────────────────────────────────

export async function adminFetchUsers(search = '') {
  const { data } = await adminHttp.get('/users', { params: search ? { search } : {} });
  return data;
}

// ─── Admin: Bookings ──────────────────────────────────────────────────────────

export async function adminFetchBookings() {
  const { data } = await adminHttp.get('/bookings');
  return data;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function applyFilters(products, { cat, brand, skill, maxPrice, sort, tags, search, limit } = {}) {
  let r = products.filter(p =>
    (cat      ? cat.split(',').includes(p.cat)     : true) &&
    (brand    ? brand.split(',').includes(p.brand) : true) &&
    (skill    ? skill.split(',').includes(p.skill) : true) &&
    (maxPrice ? p.price <= Number(maxPrice)        : true) &&
    (tags     ? tags.split(',').some(t => (p.tags||[]).includes(t)) : true)
  );
  if (search) r = searchProducts(r, search);
  if (sort === 'low')    r = [...r].sort((a,b) => a.price - b.price);
  else if (sort === 'high')   r = [...r].sort((a,b) => b.price - a.price);
  else if (sort === 'rating') r = [...r].sort((a,b) => b.rating - a.rating);
  else if (!search) r = [...r].sort((a,b) => (b.tags?.length||0) - (a.tags?.length||0));
  if (limit) r = r.slice(0, Number(limit));
  return r;
}
