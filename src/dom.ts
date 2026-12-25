export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let timer: number | undefined;
export function toast(msg: string, error = false): void {
  const el = $('toast');
  el.textContent = msg;
  el.classList.toggle('error', error);
  el.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => (el.hidden = true), error ? 6000 : 3500);
}
