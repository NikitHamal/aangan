// Asks before a tool is downloaded, wherever it is first needed.
import * as tools from './tools.js';
import * as jobs from './jobs.js';
import { button, el, say, setProgress, sheet } from './ui.js';
import { sizeText, t } from './state.js';

/** True when the tool is here, or was downloaded just now. With patient it also waits for a download that goes on after the card was closed. */
export async function need(id, patient) {
  if (await tools.has(id)) return true;
  let tool;
  try { tool = (await tools.list()).find(x => x.id === id); } catch { say(t('error.site'), { urgent: true }); return false; }
  let ok = false;
  const label = t('tool.' + id);
  const meter = setProgress(el('div', { class: 'meter', hidden: true }, el('i')), 0, label);
  const reset = () => { get.disabled = false; meter.hidden = true; setProgress(meter, 0, label); get.lastChild.textContent = t('tool.get', { size: sizeText(tool.size) }); };
  const get = button(t('tool.get', { size: sizeText(tool.size) }), async () => {
    get.disabled = true; meter.hidden = false; setProgress(meter, 0, label);
    try { ok = !!await jobs.download(id, p => { setProgress(meter, p, label); get.lastChild.textContent = t('downloading', { p: Math.round(p * 100) }); }); if (ok) box.close(); else reset(); }
    catch (e) { say(t('error.' + (e.kind || 'net').replace('net', 'site')), { urgent: true }); reset(); }
  }, { kind: 'gold', icon: 'download' });
  const box = sheet(t('tool.' + id), el('p', { class: 'lead' }, t(`tool.${id}.text`)), meter, el('div', { class: 'actions' }, get), el('p', { class: 'fine' }, el('a', { href: tool.link, target: '_blank', rel: 'noopener' }, tool.credit)));
  if (jobs.find('download', id)) get.click();  // it is on its way already
  await box.done;
  return ok || !!(patient && await jobs.find('download', id)?.end.catch(() => false));
}
