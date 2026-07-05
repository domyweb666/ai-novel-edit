import React, { useState, useRef, useEffect, lazy, Suspense } from 'react';
import {
  Download, Upload, ChevronDown, Search, FileText, Wand2, Rows3, BarChart3,
  Moon, Sun, PanelLeft, PanelLeftClose,
  Users, Key, BookOpen, Network, Lightbulb, Menu, RotateCcw,
} from 'lucide-react';
import { NovelProvider, dispatch } from './context';
import { useNovelStore } from './store';
import Sidebar from './Sidebar';
import SceneView from './SceneView';
import { exportFullProjectWord } from './exportWord';
import AutoMemoryWorker from './AutoMemoryWorker';
import AutoHandoffWorker from './AutoHandoffWorker';
import AutoReflectWorker from './AutoReflectWorker';
import { savePreImportBackup, pushBackup } from './backup';
import { BACKUP_INTERVAL_MS } from './constants';
import { ToastProvider, toast } from './Toast';
import { checkClaude } from './api';
import ProjectSelector from './ProjectSelector';
import { backToSelector } from './novelManager';

// 次要視圖與所有 Modal 動態載入：主 bundle 只留寫作主畫面，首屏快
const StoryboardView = lazy(() => import('./StoryboardView'));
const BrainstormView = lazy(() => import('./BrainstormView'));
const QuickStartModal = lazy(() => import('./QuickStartModal'));
const LorebookModal = lazy(() => import('./Modals').then(m => ({ default: m.LorebookModal })));
const RelationshipModal = lazy(() => import('./Modals').then(m => ({ default: m.RelationshipModal })));
const CharacterModal = lazy(() => import('./Modals').then(m => ({ default: m.CharacterModal })));
const CharactersModal = lazy(() => import('./Modals').then(m => ({ default: m.CharactersModal })));
const ProseModal = lazy(() => import('./Modals').then(m => ({ default: m.ProseModal })));
const SearchModal = lazy(() => import('./SearchModal').then(m => ({ default: m.SearchModal })));
const CharacterCoachModal = lazy(() => import('./CharacterCoachModal').then(m => ({ default: m.CharacterCoachModal })));
const ChaptersModal = lazy(() => import('./ChaptersModal').then(m => ({ default: m.ChaptersModal })));
const StatsModal = lazy(() => import('./StatsModal').then(m => ({ default: m.StatsModal })));
const BranchMapModal = lazy(() => import('./BranchMapModal').then(m => ({ default: m.BranchMapModal })));
const BackupModal = lazy(() => import('./BackupModal').then(m => ({ default: m.BackupModal })));
const AudienceSimulatorModal = lazy(() => import('./AudienceSimulator').then(m => ({ default: m.AudienceSimulatorModal })));

function MenuSection({ title, children }) {
  return (
    <div className="py-1.5">
      <div className="px-3 py-1 text-sm font-semibold text-stone-400 dark:text-stone-500 uppercase tracking-wider">{title}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function MenuBtn({ icon, label, onClick, danger }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm rounded-lg transition-colors
        ${danger
          ? 'text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40'
          : 'text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800/80'}`}
    >
      <span className="text-stone-400 dark:text-stone-500 shrink-0">{icon}</span>
      {label}
    </button>
  );
}

function AppInner() {
  // 只訂閱 render 真正用到的欄位，避免串流/打字時整個 App 跟著重繪。
  const apiKey = useNovelStore(s => s.apiKey);
  const novelTitle = useNovelStore(s => s.novelTitle);

  const [viewMode, setViewMode] = useState('scene'); // 'scene' | 'storyboard'
  const [modal, setModal] = useState(null);
  const [showSearch, setShowSearch] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showBackup, setShowBackup] = useState(false);
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [keyDraft, setKeyDraft] = useState(apiKey);
  /** 左側劇本結構：預設展開，可由頂欄收合 */
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [uiTheme, setUiTheme] = useState(() => localStorage.getItem('novel_ui_theme') || 'light');
  const [menuOpen, setMenuOpen] = useState(false);
  const [showQuickStart, setShowQuickStart] = useState(false);
  const [claudeStatus, setClaudeStatus] = useState({ reachable: true, available: true });
  const [showBackendHelp, setShowBackendHelp] = useState(false); // 後端狀態說明＋重試
  const [checkingBackend, setCheckingBackend] = useState(false);
  const [moreExports, setMoreExports] = useState(false); // 漢堡選單「更多匯出格式」

  const fileRef = useRef(null);
  const sceneViewRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    const handler = e => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowSearch(v => !v);
      }
      if (e.key === 'Escape') {
        setShowSearch(false);
        setShowStats(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);



  useEffect(() => {
    document.documentElement.classList.toggle('dark', uiTheme === 'dark');
    localStorage.setItem('novel_ui_theme', uiTheme);
  }, [uiTheme]);

  // 偵測本機 Claude 後端狀態（文字生成走訂閱），啟動時與每 20 秒一次
  useEffect(() => {
    let alive = true;
    const ping = () => checkClaude().then(s => { if (alive) setClaudeStatus(s); });
    ping();
    const id = setInterval(ping, 20000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  // 定時自動備份到本機 IndexedDB（擋「一夜歸零」）
  useEffect(() => {
    const id = setInterval(() => { pushBackup('auto').catch(err => console.warn('auto backup failed', err)); }, BACKUP_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setKeyDraft(apiKey);
  }, [apiKey]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 新建小說後自動開 Quick Start；或預設空專案仍空時也開
  useEffect(() => {
    const snapshot = useNovelStore.getState();
    if (snapshot.pendingQuickStart) {
      setShowQuickStart(true);
      useNovelStore.setState({ pendingQuickStart: false });
      return;
    }
    const acts = snapshot.acts || [];
    const firstScene = acts[0]?.scenes?.[0];
    const isEmpty = snapshot.novelTitle === '我的小說'
      && firstScene
      && (!firstScene.history || firstScene.history.length === 0);
    if (isEmpty) {
      setShowQuickStart(true);
    }
  }, []);

  const applyKey = () => {
    dispatch({ type: 'SET_API_KEY', v: keyDraft.trim() });
    setShowKeyInput(false);
  };

  const saveJSON = () => {
    const blob = new Blob([JSON.stringify(useNovelStore.getState(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${novelTitle || '小說'}.novel.json`;
    a.click();
    URL.revokeObjectURL(url);
    URL.revokeObjectURL(url);
  };

  const exportProjectWord = mode => {
    exportFullProjectWord(useNovelStore.getState(), mode);
  };

  const loadNovel = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      let data;
      try {
        data = JSON.parse(ev.target.result);
      } catch {
        toast.error('無法解析檔案：這不是有效的 JSON。');
        return;
      }
      // 基本格式驗證：擋掉匯入半損檔／錯檔直接蓋掉整本書
      if (!data || typeof data !== 'object' || !Array.isArray(data.acts) || !Array.isArray(data.characters)) {
        toast.error('檔案格式不對（缺少 acts / characters 陣列），已取消匯入。');
        return;
      }
      if (!window.confirm('匯入會「覆蓋」目前整個專案。系統會先自動備份現況，確定要繼續嗎？')) return;
      try {
        await savePreImportBackup(); // 覆寫前先存現況，之後可從「備份 / 還原」救回
      } catch (err) {
        console.warn('pre-import backup failed', err);
      }
      dispatch({ type: 'LOAD', data });
      toast.success('已匯入專案（原內容已備份，可從「備份 / 還原」復原）。');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const navigateToScene = (actId, sceneId) => {
    dispatch({ type: 'SELECT_SCENE', actId, sceneId });
  };

  const backToProjects = () => { backToSelector(); };

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[var(--surface)] text-[var(--on-surface)]">

      {/* 頂部選單列：Lumina Scribe 毛玻璃導覽 */}
      <header className="fixed left-0 right-0 top-0 z-50 flex h-14 items-center gap-0 border-b border-stone-200/50 bg-stone-100/70 dark:border-stone-800/50 dark:bg-stone-900/80 backdrop-blur-xl px-2 sm:gap-2 sm:px-4 transition-colors">
        <button
          type="button"
          onClick={() => setSidebarCollapsed(c => !c)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/50 dark:text-stone-400 dark:hover:bg-stone-800/50 hover:text-emerald-500 dark:hover:text-emerald-400 transition-colors"
          title={sidebarCollapsed ? '展開劇本結構' : '收起劇本結構'}
          aria-expanded={!sidebarCollapsed}
        >
          {sidebarCollapsed ? <PanelLeft size={18} strokeWidth={1.75} /> : <PanelLeftClose size={18} strokeWidth={1.75} />}
        </button>
        <div className="ml-1 mr-4 hidden md:flex items-center">
          <h1 className="text-lg font-headline italic tracking-wide text-emerald-800 dark:text-emerald-200">Lumina Scribe</h1>
        </div>
        <nav className="flex items-center gap-1 font-label text-[13px] uppercase tracking-wider sm:gap-2">
          {/* Main View Toggle */}
          <div className="flex bg-stone-200/50 dark:bg-stone-800/50 rounded-lg p-0.5 mr-1">
            <button
              onClick={() => setViewMode('scene')}
              className={`px-3 py-1.5 rounded-md transition-all ${viewMode === 'scene' ? 'bg-white dark:bg-stone-700 text-emerald-700 dark:text-emerald-400 shadow-sm font-bold' : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'}`}
            >寫作</button>
            <button
              onClick={() => { setViewMode('storyboard'); setSidebarCollapsed(true); }}
              className={`px-3 py-1.5 rounded-md transition-all ${viewMode === 'storyboard' ? 'bg-white dark:bg-stone-700 text-emerald-700 dark:text-emerald-400 shadow-sm font-bold' : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'}`}
            >看板</button>
          </div>

          {/* 切換 / 管理小說 */}
          <button
            onClick={backToProjects}
            title="切換 / 管理小說"
            className="flex items-center gap-1.5 max-w-[9rem] px-2.5 py-1.5 rounded-lg text-stone-500 hover:bg-stone-200/50 dark:text-stone-400 dark:hover:bg-stone-800/50 transition-colors"
          >
            <BookOpen size={15} className="shrink-0" />
            <span className="truncate normal-case tracking-normal text-[13px]">{novelTitle}</span>
          </button>

          {/* Search button */}
          <button onClick={() => setShowSearch(true)} title="全文搜尋 (Ctrl+K)" className="p-2 text-stone-500 hover:bg-stone-200/50 dark:hover:bg-stone-800/50 rounded-lg">
            <Search size={16} />
          </button>

          {/* Theme toggle */}
          <button onClick={() => setUiTheme(t => t==='dark'?'light':'dark')} title="切換主題" className="p-2 text-stone-500 hover:bg-stone-200/50 dark:hover:bg-stone-800/50 rounded-lg">
            {uiTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          {/* Hamburger / overflow menu */}
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen(o => !o)}
              title="更多功能"
              className={`p-2 rounded-lg transition-colors ${menuOpen ? 'bg-stone-200/70 dark:bg-stone-700/70 text-stone-900 dark:text-stone-100' : 'text-stone-500 hover:bg-stone-200/50 dark:hover:bg-stone-800/50'}`}
            >
              <Menu size={16} />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-full mt-1 w-56 bg-white dark:bg-stone-900 shadow-xl border border-stone-200 dark:border-stone-800 rounded-xl p-1.5 z-[60]">
                <MenuSection title="素材">
                  <MenuBtn icon={<Users size={15} />} label="角色" onClick={() => { setModal('characters'); setMenuOpen(false); }} />
                  <MenuBtn icon={<BookOpen size={15} />} label="世界觀" onClick={() => { setModal('lorebook'); setMenuOpen(false); }} />
                  <MenuBtn icon={<Network size={15} />} label="關係圖" onClick={() => { setModal('relationships'); setMenuOpen(false); }} />
                </MenuSection>
                <div className="h-px bg-stone-200 dark:bg-stone-800 my-1" />
                <MenuSection title="AI 工具">
                  <MenuBtn icon={<Lightbulb size={15} />} label="靈感腦暴" onClick={() => { setViewMode('brainstorm'); setMenuOpen(false); }} />
                  <MenuBtn icon={<Wand2 size={15} />} label="角色助手" onClick={() => { setModal('charcoach'); setMenuOpen(false); }} />
                </MenuSection>
                <div className="h-px bg-stone-200 dark:bg-stone-800 my-1" />
                <MenuSection title="管理">
                  <MenuBtn icon={<BarChart3 size={15} />} label="專案統計" onClick={() => { setShowStats(true); setMenuOpen(false); }} />
                  <MenuBtn icon={<Rows3 size={15} />} label="章節編排" onClick={() => { setModal('chapters'); setMenuOpen(false); }} />
                  <MenuBtn icon={<RotateCcw size={15} />} label="備份 / 還原" onClick={() => { setShowBackup(true); setMenuOpen(false); }} />
                </MenuSection>
                <div className="h-px bg-stone-200 dark:bg-stone-800 my-1" />
                <MenuSection title="匯出 / 匯入">
                  <MenuBtn icon={<Download size={15} />} label="儲存 JSON" onClick={() => { saveJSON(); setMenuOpen(false); }} />
                  <MenuBtn icon={<Upload size={15} />} label="載入 JSON" onClick={() => { fileRef.current?.click(); setMenuOpen(false); }} />
                  <MenuBtn icon={<FileText size={15} />} label="匯出 Word" onClick={() => { exportProjectWord('current'); setMenuOpen(false); }} />
                  <MenuBtn
                    icon={<ChevronDown size={15} className={`transition-transform ${moreExports ? 'rotate-180' : ''}`} />}
                    label={moreExports ? '收起更多格式' : '更多格式…'}
                    onClick={() => setMoreExports(v => !v)}
                  />
                  {moreExports && (
                    <>
                      <MenuBtn icon={<FileText size={15} />} label="Word — 正式稿" onClick={() => { exportProjectWord('canon'); setMenuOpen(false); }} />
                      <MenuBtn icon={<FileText size={15} />} label="Word — 草稿" onClick={() => { exportProjectWord('working'); setMenuOpen(false); }} />
                    </>
                  )}
                </MenuSection>
              </div>
            )}
          </div>
        </nav>
        
        {/* Claude 訂閱狀態 + 寫作模型切換 */}
        <div className="ml-auto flex items-center gap-2">
          <div
            title="自動配模型：大綱、角色等「規劃」用 Opus 拼結構與創意；正文寫作、壓縮、反思等「寫字」用 Sonnet 跑量、又快又省額度。"
            className="hidden sm:flex items-center px-2.5 py-1.5 rounded-lg text-xs font-medium tracking-wide bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400 cursor-default"
          >
            規劃 Opus · 寫字 Sonnet
          </div>
          {/* 狀態燈可點：離線時給出路（怎麼啟動＋一鍵重試），不再是死燈 */}
          <button
            type="button"
            onClick={() => setShowBackendHelp(true)}
            title={claudeStatus.available ? 'Claude 訂閱就緒（點擊看詳情）' : '點擊查看怎麼啟動後端'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              claudeStatus.available
                ? 'bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20'
                : 'bg-amber-500/10 text-amber-600 hover:bg-amber-500/20'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${claudeStatus.available ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`} />
            {claudeStatus.available ? 'Claude' : (claudeStatus.reachable ? '未登入' : '後端離線')}
          </button>

          {/* Gemini key（選填，只給 RAG 檢索 + 生圖用）*/}
          {!apiKey ? (
            <button onClick={() => setShowKeyInput(true)} title="設定 Gemini Key（選填：RAG 檢索與生圖才需要）" className="flex items-center gap-1.5 bg-stone-500/10 text-stone-500 px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider">
              <Key size={12} />
              Gemini 選填
            </button>
          ) : (
            <button onClick={() => setShowKeyInput(true)} title="修改 API Key" className="p-2 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 rounded-lg">
              <Key size={14} />
            </button>
          )}
          {showBackendHelp && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => setShowBackendHelp(false)}>
              <div className="bg-white dark:bg-stone-900 p-6 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 w-[26rem] max-w-[92vw] space-y-4" onClick={e => e.stopPropagation()}>
                <h3 className="font-headline italic text-lg text-stone-900 dark:text-stone-100 flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${claudeStatus.available ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`} />
                  Claude 後端狀態
                </h3>
                <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                  {claudeStatus.available
                    ? '一切就緒：文字生成走你的 Claude 訂閱，可以開始寫了。'
                    : claudeStatus.reachable
                      ? '後端有開，但 claude CLI 還沒登入。請開一個終端機執行 claude 並完成登入，再按下方重新檢查。'
                      : '本機後端還沒啟動。文字生成需要它把請求轉給你的 Claude 訂閱。'}
                </p>
                {!claudeStatus.reachable && (
                  <div className="rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 p-4 text-sm leading-relaxed text-stone-600 dark:text-stone-300 space-y-1.5">
                    <div className="font-semibold text-stone-800 dark:text-stone-100">怎麼啟動（一次搞定）</div>
                    <div>1. 打開專案資料夾</div>
                    <div>2. 點兩下 <code className="rounded bg-stone-200 dark:bg-stone-800 px-1.5 py-0.5 text-[13px]">start-novel.bat</code></div>
                    <div>3. 它會自動開後端＋前端＋瀏覽器，等狀態燈變綠即可</div>
                  </div>
                )}
                <div className="flex gap-3">
                  <button
                    onClick={async () => {
                      setCheckingBackend(true);
                      const s = await checkClaude();
                      setClaudeStatus(s);
                      setCheckingBackend(false);
                      if (s.available) toast.success('Claude 後端已就緒！');
                      else toast.warn(s.reachable ? '後端在，但 claude CLI 還沒登入。' : '還是連不到後端，請先跑 start-novel.bat。');
                    }}
                    disabled={checkingBackend}
                    className="flex-1 btn-primary-editorial py-2.5 rounded-xl text-sm font-bold disabled:opacity-50"
                  >
                    {checkingBackend ? '檢查中…' : '重新檢查'}
                  </button>
                  <button onClick={() => setShowBackendHelp(false)} className="px-4 py-2.5 text-sm text-stone-500 hover:text-stone-800 dark:hover:text-stone-200">關閉</button>
                </div>
              </div>
            </div>
          )}
          {showKeyInput && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm">
               <div className="bg-white dark:bg-stone-900 p-6 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 w-80 space-y-4">
                  <h3 className="font-headline italic text-lg text-stone-900 dark:text-stone-100 flex items-center gap-2">
                    <Key size={18} className="text-emerald-600" />
                    Gemini API Configuration
                  </h3>
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={e => setKeyDraft(e.target.value)}
                    className="w-full bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 rounded-xl px-4 py-2.5 text-sm text-stone-900 dark:text-stone-100"
                    placeholder="貼上您的 API Key..."
                  />
                  <div className="flex gap-3">
                    <button onClick={applyKey} className="flex-1 btn-primary-editorial py-2.5 rounded-xl text-sm font-bold uppercase">Apply</button>
                    <button onClick={() => setShowKeyInput(false)} className="px-4 py-2.5 text-sm text-stone-500 hover:text-stone-800 dark:hover:text-stone-200">Cancel</button>
                  </div>
               </div>
            </div>
          )}
        </div>
      </header>

      {/* 左側劇本結構：預設顯示 */}
      <aside
        className={`fixed bottom-0 left-0 top-11 z-40 flex w-[min(18rem,85vw)] flex-col overflow-hidden border-r border-[var(--outline-variant)] bg-[var(--surface-container-low)] shadow-ambient transition-transform duration-200 ease-out motion-reduce:transition-none ${
          sidebarCollapsed ? '-translate-x-full' : 'translate-x-0'
        }`}
      >
        <Sidebar embedded />
      </aside>

      <div
        className={`flex w-full min-w-0 flex-1 flex-col pt-14 transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
          sidebarCollapsed || viewMode === 'storyboard' ? 'pl-0' : 'pl-[min(18rem,85vw)]'
        }`}
      >
        <div className={`flex w-full min-w-0 flex-col ${viewMode === 'scene' ? 'flex' : 'hidden'}`}>
          <SceneView
            ref={sceneViewRef}
            onOpenProse={() => setModal('prose')}
            onOpenStats={() => setShowStats(true)}
            onOpenCharCoach={() => setModal('charcoach')}
            sidebarCollapsed={sidebarCollapsed}
          />
        </div>
        {viewMode === 'storyboard' && (
          <div className="flex min-h-[calc(100dvh-3.5rem)] w-full flex-col bg-[var(--surface-container-lowest)] dark:bg-[var(--ds-background)]">
            <Suspense fallback={<div className="p-8 text-sm text-stone-400">載入看板…</div>}>
              <StoryboardView
                onSelectScene={(actId, sceneId) => {
                  dispatch({ type: 'SELECT_SCENE', actId, sceneId });
                  setViewMode('scene');
                  setSidebarCollapsed(false);
                }}
              />
            </Suspense>
          </div>
        )}
        {viewMode === 'brainstorm' && (
          <div className="flex min-h-[calc(100dvh-3.5rem)] w-full flex-col">
            <Suspense fallback={<div className="p-8 text-sm text-stone-400">載入腦暴…</div>}>
              <BrainstormView />
            </Suspense>
          </div>
        )}
      </div>
      <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={loadNovel} />

      <Suspense fallback={null}>
      {showSearch && (
        <SearchModal
          onClose={() => setShowSearch(false)}
          onNavigate={navigateToScene}
          onOpenLorebook={() => {
            setShowSearch(false);
            setModal('lorebook');
          }}
          onOpenModal={m => { setShowSearch(false); setModal(m); }}
          onSetViewMode={v => { setShowSearch(false); setViewMode(v); }}
          onToggleTheme={() => setUiTheme(t => t === 'dark' ? 'light' : 'dark')}
          onSaveJSON={() => { setShowSearch(false); saveJSON(); }}
          onExportWord={m => { setShowSearch(false); exportProjectWord(m); }}
        />
      )}

      {showStats && <StatsModal onClose={() => setShowStats(false)} />}
      {showBackup && <BackupModal onClose={() => setShowBackup(false)} />}

      {modal === 'lorebook' && <LorebookModal onClose={() => setModal(null)} />}
      {modal === 'relationships' && <RelationshipModal onClose={() => setModal(null)} />}
      {modal === 'prose' && <ProseModal onClose={() => setModal(null)} />}
      {modal === 'audience' && <AudienceSimulatorModal onClose={() => setModal(null)} />}
      {modal === 'characters' && (
        <CharactersModal
          onClose={() => setModal(null)}
          onEditChar={id => setModal({ type: 'char', id })}
        />
      )}
      {modal?.type === 'char' && (
        <CharacterModal charId={modal.id} onClose={() => setModal(null)} />
      )}
      {modal === 'charcoach' && <CharacterCoachModal onClose={() => setModal(null)} />}
      {modal === 'chapters' && <ChaptersModal onClose={() => setModal(null)} />}
      {modal === 'branchmap' && <BranchMapModal onClose={() => setModal(null)} />}
      {showQuickStart && <QuickStartModal onClose={() => setShowQuickStart(false)} />}
      </Suspense>
    </div>
  );
}

export default function App() {
  const currentNovelId = useNovelStore(s => s.currentNovelId);
  return (
    <ToastProvider>
      {currentNovelId ? (
        <NovelProvider>
          <AppInner />
          <AutoMemoryWorker />
          <AutoHandoffWorker />
          <AutoReflectWorker />
        </NovelProvider>
      ) : (
        <ProjectSelector />
      )}
    </ToastProvider>
  );
}
