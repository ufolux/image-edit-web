export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const all = <T extends HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];

/** 一组按钮里哪个是选中的。 */
export function press(sel: string, on: (b: HTMLButtonElement) => boolean): void {
  all<HTMLButtonElement>(sel).forEach((b) => b.setAttribute('aria-pressed', String(on(b))));
}

let timer: number | undefined;
export function toast(msg: string, error = false): void {
  const el = $('toast');
  el.textContent = msg;
  el.classList.toggle('error', error);
  el.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => (el.hidden = true), error ? 6000 : 3500);
}
