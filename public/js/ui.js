// Small helpers. html`` escapes every value, so names typed by users can never become markup.
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const put = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : v === null || v === undefined || v === false ? '' : esc(v));
export const html = (t, ...v) => new Safe(t.reduce((a, s, i) => a + put(v[i - 1]) + s));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export class ApiError extends Error {}
export async function api(method, url, body) {
  let r;
  try { r = await fetch('/api' + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }); }
  catch { throw new ApiError('You seem to be offline. Check your connection and try again.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new ApiError(data.error ?? 'Something went wrong. Please try again.'), { field: data.field, status: r.status });
  return data;
}
let timer;
export function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 5000); }

export const field = (name, label, { type = 'text', value = '', hint, attrs = '' } = {}) => html`<div class="field"><label for="${name}">${label}</label>${hint && html`<p class="hint" id="${name}-hint">${hint}</p>`}<input id="${name}" name="${name}" type="${type}" value="${value}" ${new Safe(attrs)} aria-describedby="${hint ? name + '-hint ' : ''}${name}-err"><p class="err" id="${name}-err"></p></div>`;
const clear = (form) => { $$('.err', form).forEach((e) => { e.textContent = ''; }); $$('[aria-invalid]', form).forEach((e) => e.removeAttribute('aria-invalid')); };
export function onSubmit(form, fn) {
  form.noValidate = true;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); clear(form);
    const b = $('[type=submit]', form); if (b.disabled) return; b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(form)), form); }
    catch (x) {
      if (!(x instanceof ApiError)) { console.error(x); x = new ApiError('Something went wrong. Please try again.'); }
      const input = x.field && form.elements[x.field], el = x.field && $(`#${x.field}-err`, form);
      if (el) { el.textContent = x.message; const i = input?.length && !input.options ? input[0] : input; i?.setAttribute('aria-invalid', 'true'); i?.focus(); }
      else { const f = $('.form-err', form); if (f) f.textContent = x.message; else toast(x.message); }
    } finally { b.disabled = false; }
  });
}
export const act = (el, fn) => el?.addEventListener('click', async () => { el.disabled = true; try { await fn(); } catch (e) { toast(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'); console.warn(e); } finally { el.disabled = false; } });
export const rs = (n) => 'Rs. ' + Number(n).toLocaleString('en-PK');
export const when = (d) => new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
export const time = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
export const initials = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export function confirmBox(title, text, yes, no = 'Go back') {
  return new Promise((ok) => {
    const d = document.createElement('dialog'); d.className = 'box'; d.setAttribute('aria-labelledby', 'cb-t');
    d.innerHTML = html`<h2 id="cb-t">${title}</h2><p>${text}</p><form method="dialog" class="row"><button class="btn" value="y">${yes}</button><button class="btn ghost" value="">${no}</button></form>`;
    document.body.append(d); d.addEventListener('close', () => { ok(d.returnValue === 'y'); d.remove(); }); d.showModal();
  });
}
