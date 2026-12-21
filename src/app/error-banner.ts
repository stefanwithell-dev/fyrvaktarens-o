import { ErrorHandler, Injectable } from '@angular/core';

/** Saved by OnlineService: the online match this phone goes back into at start. */
const ROOM_KEY = 'fyrvaktarens_o_online_room';

/**
 * Shows an error that would otherwise only reach the console, so a person on a phone can see
 * (and send) what went wrong, with a way out of an online match that keeps failing. Built with
 * plain DOM, since Angular's own rendering may be what broke.
 */
@Injectable()
export class ShowErrors implements ErrorHandler {
  private shown = false;

  handleError(error: unknown): void {
    console.error(error);
    if (this.shown || typeof document === 'undefined' || !document.body) return;
    this.shown = true;
    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const where = error instanceof Error ? (error.stack ?? '').split('\n').slice(1, 3).map((line) => line.trim()).join(' · ') : '';

    const box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;z-index:1000;left:8px;right:8px;bottom:8px;padding:12px 14px;border-radius:12px;'
      + 'background:#2a1416;color:#ffe9e2;border:1px solid #e0603c;font:14px/1.35 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)';
    const title = document.createElement('strong');
    title.textContent = 'Något gick fel. Ta gärna en skärmdump.';
    const detail = document.createElement('div');
    detail.style.cssText = 'margin:6px 0 10px;font:12px/1.35 ui-monospace,monospace;word-break:break-word;opacity:.85';
    detail.textContent = where ? `${text} (${where})` : text;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    const button = (label: string, run: () => void) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = label;
      element.style.cssText = 'padding:8px 12px;border-radius:8px;border:1px solid #f6d891;background:#3a2a1a;color:#fff6dd;font:600 14px system-ui,sans-serif';
      element.addEventListener('click', run);
      row.append(element);
    };
    button('Ladda om', () => location.reload());
    button('Lämna onlinepartiet', () => {
      try { localStorage.removeItem(ROOM_KEY); } catch { /* private mode */ }
      location.reload();
    });
    button('Stäng', () => box.remove());
    box.append(title, detail, row);
    document.body.append(box);
  }
}
