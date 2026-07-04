// 「省心模式」開關（localStorage）。開啟後：角色自動反思（AutoReflectWorker）
// ＋ 自動推演前自動存版本快照。獨立成非元件模組，讓 worker/元件都能 import，
// 又不破壞 React Fast Refresh（元件檔只該匯出元件）。
const FLAG = 'novel_auto_reflect';
export function isAutoReflectOn() { try { return localStorage.getItem(FLAG) === '1'; } catch { return false; } }
export function setAutoReflect(on) { try { localStorage.setItem(FLAG, on ? '1' : '0'); } catch { /* ignore */ } }
