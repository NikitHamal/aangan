// Asks before a tool is downloaded, wherever it is first needed.
import * as tools from './tools.js';
import { button, el, say, sheet } from './ui.js';
import { sizeText, t } from './state.js';

/** True when the tool is here, or was downloaded just now. */
export async function need(id) {
  if (await tools.has(id)) return true;
  let tool;
  try { tool = (await tools.list()).find(x => x.id === id); } catch { say(t('error.net')); return false; }
  let ok = false;
  const meter = el('div', { class: 'meter', hidden: true }, el('i'));
  const get = button(t('tool.get', { size: sizeText(tool.size) }), async () => {
    get.disabled = true; meter.hidden = false;
    try { await tools.get(id, p => { meter.style.setProperty('--part', p); get.lastChild.textContent = t('downloading', { p: Math.round(p * 100) }); }); ok = true; box.close(); }
    catch (e) { say(t('error.' + (e.kind || 'net'))); get.disabled = false; get.lastChild.textContent = t('tool.get', { size: sizeText(tool.size) }); }
  }, { kind: 'gold', icon: 'download' });
  const box = sheet(t('tool.' + id), el('p', { class: 'lead' }, t(`tool.${id}.text`)), meter, el('div', { class: 'actions' }, get), el('p', { class: 'fine' }, el('a', { href: tool.link, target: '_blank', rel: 'noopener' }, tool.credit)));
  await box.done;
  return ok;
}
