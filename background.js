// רענון ברקע: בודק את הכללים כל N דקות, מעדכן את התג על האייקון ושולח התראת כרום על אירוע חדש.
import { loadState, saveState, fetchAll, evaluate, applyAlerts, persistDiscoveries } from './core.js';

const DASH = 'dashboard.html';

async function schedule() {
  const st = await loadState();
  await chrome.alarms.create('refresh', { periodInMinutes: Math.max(5, Number(st.settings.refreshMinutes) || 15) });
}

async function run() {
  try {
    const st = await loadState();
    const data = await fetchAll(st);
    const ev = evaluate(st, data);
    if (persistDiscoveries(st, ev)) await saveState(st);
    await applyAlerts(ev);
  } catch (e) {
    console.warn('refresh failed', e);
  }
}

async function openDashboard() {
  const url = chrome.runtime.getURL(DASH);
  const [tab] = await chrome.tabs.query({ url });
  if (tab) { await chrome.tabs.update(tab.id, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); }
  else await chrome.tabs.create({ url });
}

chrome.runtime.onInstalled.addListener(() => { schedule(); run(); openDashboard(); });
chrome.runtime.onStartup.addListener(() => { schedule(); run(); });
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'refresh') run(); });
chrome.action.onClicked.addListener(openDashboard);
chrome.notifications.onClicked.addListener(id => { chrome.notifications.clear(id); openDashboard(); });
chrome.runtime.onMessage.addListener(msg => { if (msg?.type === 'reschedule') schedule(); });
