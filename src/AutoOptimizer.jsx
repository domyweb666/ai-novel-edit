/**
 * AutoOptimizer — 自動優化故事生成引擎
 *
 * 靈感來自 karpathy/autoresearch 的設計哲學：
 *   - 固定「實驗預算」（N 次迭代）
 *   - AI 智能體自主提出修改方案（類比 train.py 的修改）
 *   - 評審 AI 評分（類比 val_bpb）
 *   - 分數提升則保留，否則回溯至最佳狀態
 *   - 輸出完整實驗日誌
 *
 * 可優化的目標（類比 program.md）：
 *   - 角色當前狀態 (currentState)
 *   - 角色說話風格 (speakingStyle)
 *   - 場景導演目標 (plotGoal)
 *   - 場景環境描述 (setting)
 *   - 注入旁白事件 (narrator_inject)
 */

import React, { useState, useRef } from 'react';
import {
  Play, Square, TrendingUp, TrendingDown, Minus,
  ChevronDown, ChevronRight, Zap, RotateCcw, CheckCheck,
  FlaskConical, Target, Trophy,
} from 'lucide-react';
import { Modal } from './Modals';
import { useNovel } from './context';
import { callGemini, isClaudeReady } from './api';
import { buildSystemPrompt, buildUserMessage } from './prompts';
import { toast } from './Toast';

// ── Prompt builders ───────────────────────────────────────────────────

function buildJudgePrompts(goal, generatedText, char, scene) {
  const system = `你是一位專業的創意寫作評審。根據「優化目標」對生成的角色內容評分。
輸出必須是純 JSON（不含任何 markdown 包裹），格式：
{"score":7.5,"feedback":"一句話評語","issues":["問題1","問題2"],"suggestions":["建議1","建議2"]}`;

  const user = `【優化目標】${goal}

【角色】${char.name}（核心性格：${char.corePersonality}，當前狀態：${char.currentState}）
【場景】${scene.title} — ${scene.setting}
【場景目標】${scene.plotGoal}

【生成的內容】
${generatedText}

請評分，輸出 JSON：`;

  return { system, user };
}

/**
 * 合併版：評審評分 + 同時提出下一輪優化建議（將 2 次 API 呼叫合併為 1 次）
 */
function buildJudgeAndAgentPrompts(goal, generatedText, char, scene, experimentLog, workingChars, workingScene) {
  const logText =
    experimentLog.length === 0
      ? '（尚無實驗記錄）'
      : experimentLog
          .slice(-3) // 只送最近 3 輪以節省 token
          .map(
            (e, i) =>
              `實驗${e.iteration} [${e.kept ? '✓保留' : '✗捨棄'}] 分數:${e.score}/10\n行動: ${e.action}\n評審: ${e.feedback}`,
          )
          .join('\n\n');

  const system = `你同時擔任兩個角色：(A) 評審 與 (B) 優化智能體。

(A) 根據「優化目標」對生成內容評分。
(B) 根據評分與實驗記錄，提出下一個優化方案（每次只改一項）。

可選的修改類型：character_state, character_style, scene_plotGoal, scene_setting, narrator_inject

輸出必須是純 JSON（不含 markdown 包裹），格式：
{"score":7.5,"feedback":"一句話評語","issues":["問題1"],"suggestions":["建議1"],"next_proposal":{"reasoning":"分析思路","action":"一句話摘要","change_type":"character_state","target_char_id":"角色id或null","new_value":"新文字值"}}`;

  const user = `【優化目標】${goal}

【角色】${char.name}（核心性格：${char.corePersonality}，當前狀態：${char.currentState}）
【場景】${scene.title} — ${scene.setting}
【場景目標】${scene.plotGoal}

【生成的內容】
${generatedText}

【實驗記錄】
${logText}

【當前設定快照】
角色：
${workingChars.map(c => `  [${c.id}] ${c.name} 狀態:${c.currentState} 風格:${c.speakingStyle}`).join('\n')}
場景描述: ${workingScene.setting}
場景目標: ${workingScene.plotGoal}

請同時 (A) 評分 和 (B) 提出下一輪建議，輸出 JSON：`;

  return { system, user };
}

function buildAgentPrompts(goal, experimentLog, workingChars, workingScene) {
  const logText =
    experimentLog.length === 0
      ? '（尚無實驗記錄，這是首次基線測試之後的第一個優化提案）'
      : experimentLog
          .map(
            (e, i) =>
              `實驗${i + 1} [${e.kept ? '✓保留' : '✗捨棄'}] 分數:${e.score}/10\n行動: ${e.action}\n評審: ${e.feedback}`,
          )
          .join('\n\n');

  const system = `你是一個自主故事優化智能體（參考 autoresearch 架構）。分析實驗記錄，提出下一個最有潛力的優化方案。
每次只修改一項設定。可選的修改類型：
  character_state   — 修改某角色的「當前狀態」
  character_style   — 修改某角色的「說話風格」
  scene_plotGoal    — 修改場景的「導演目標」
  scene_setting     — 修改場景的「環境描述」
  narrator_inject   — 生成一段要注入的旁白/突發事件文字（不改設定，直接改變對話走向）

輸出必須是純 JSON（不含 markdown 包裹），格式：
{"reasoning":"分析思路（1-2句）","action":"這次實驗的一句話摘要","change_type":"character_state","target_char_id":"角色id或null","new_value":"新的文字值"}`;

  const user = `【優化目標】${goal}

【實驗記錄】
${logText}

【當前設定快照】
角色：
${workingChars.map(c => `  [${c.id}] ${c.name}\n   當前狀態: ${c.currentState}\n   說話風格: ${c.speakingStyle}`).join('\n')}

場景：
  描述: ${workingScene.setting}
  導演目標: ${workingScene.plotGoal}

請提出下一個優化方案，輸出 JSON：`;

  return { system, user };
}

// ── Parse JSON from AI response safely ───────────────────────────────
function parseJSON(raw) {
  try {
    const cleaned = raw
      .replace(/```json\s*/g, '')
      .replace(/```\s*/g, '')
      .trim();
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

// ── Apply a proposed change to working settings ───────────────────────
function applyChange(proposal, chars, scene) {
  let newChars = chars.map(c => ({ ...c }));
  let newScene = { ...scene };

  if (!proposal?.change_type) return { chars: newChars, scene: newScene };

  switch (proposal.change_type) {
    case 'character_state':
      newChars = newChars.map(c =>
        c.id === proposal.target_char_id ? { ...c, currentState: proposal.new_value } : c,
      );
      break;
    case 'character_style':
      newChars = newChars.map(c =>
        c.id === proposal.target_char_id ? { ...c, speakingStyle: proposal.new_value } : c,
      );
      break;
    case 'scene_plotGoal':
      newScene = { ...newScene, plotGoal: proposal.new_value };
      break;
    case 'scene_setting':
      newScene = { ...newScene, setting: proposal.new_value };
      break;
    case 'narrator_inject':
      // narrator_inject doesn't modify settings, handled separately in generate step
      break;
    default:
      break;
  }
  return { chars: newChars, scene: newScene };
}

// ─────────────────────────────────────────────────────────────────────
export function AutoOptimizerModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { apiKey, characters, acts, relationships, lorebook, currentSceneId } = state;

  const scene = acts.flatMap(a => a.scenes).find(s => s.sceneId === currentSceneId);
  const act = acts.find(a => a.actId === scene?.actId);
  const presentChars = characters.filter(c => scene?.presentCharacterIds.includes(c.id));

  // ── Setup state ─────────────────────────────────────────────────
  const [goal, setGoal] = useState(
    `生成的角色對話應當更具張力，完全符合角色個性，且有效推進「${scene?.plotGoal || '場景目標'}」。`,
  );
  const [budget, setBudget] = useState(5);
  const [targetCharId, setTargetCharId] = useState(presentChars[0]?.id ?? '');

  // ── Run state ───────────────────────────────────────────────────
  const [phase, setPhase] = useState('setup'); // 'setup' | 'running' | 'done'
  const [log, setLog] = useState([]);
  const [bestScore, setBestScore] = useState(0);
  const [currentIter, setCurrentIter] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');

  const abortRef = useRef(false);

  // ── Run optimization loop ────────────────────────────────────────
  const start = async () => {
    const key = apiKey.trim();
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!scene) { toast.warn('請先在左側選擇一個場景'); return; }
    if (!targetCharId) { toast.warn('請選擇目標角色'); return; }

    abortRef.current = false;
    setPhase('running');
    setLog([]);
    setBestScore(0);
    setCurrentIter(0);

    // Working copies — mutated each iteration, reverted on failure
    let workingChars = characters.map(c => ({ ...c }));
    let workingScene = { ...scene };

    // Best snapshot — what we revert to if score drops
    let bestChars = characters.map(c => ({ ...c }));
    let bestScene = { ...scene };
    let globalBest = 0;
    let prevScore = 0;

    const experiments = [];
    let pendingProposal = null; // 上一輪評審附帶的下一輪提案
    let noImprovementStreak = 0; // 連續無進步次數（早停用）

    for (let iter = 0; iter < budget; iter++) {
      if (abortRef.current) break;
      setCurrentIter(iter + 1);

      // 早停機制：連續 3 輪無進步
      if (noImprovementStreak >= 3 && iter > 1) {
        setStatusMsg('連續 3 輪無進步，提前結束');
        break;
      }

      try {
        let action = iter === 0 ? '基線測試（未改動任何設定）' : '…';
        let proposal = null;
        let narratorInject = null;

        // ── Step 1: Agent proposes (iter 0 = baseline, iter 1 = separate call, iter 2+ = from combined response) ──
        if (iter === 1) {
          // 首次提案：需要獨立呼叫 agent（因為基線評審用的是舊版 judge-only）
          setStatusMsg(`第 2 輪：智能體分析中…`);
          const { system: aSys, user: aUser } = buildAgentPrompts(
            goal, experiments, workingChars, workingScene,
          );
          const raw = await callGemini(key, aSys, aUser, 0.7);
          proposal = parseJSON(raw);
        } else if (iter > 1 && pendingProposal) {
          // 後續迭代：直接使用上一輪合併回應中的 next_proposal（省 1 次 API 呼叫）
          proposal = pendingProposal;
          pendingProposal = null;
        }

        if (iter > 0) {
          if (!proposal) {
            proposal = { action: '(提案解析失敗，沿用上輪設定)', change_type: null };
          }
          action = proposal.action || `實驗 ${iter + 1}`;

          if (proposal.change_type === 'narrator_inject') {
            narratorInject = proposal.new_value;
            action = `旁白注入：「${narratorInject?.slice(0, 30)}…」`;
          } else {
            const applied = applyChange(proposal, workingChars, workingScene);
            workingChars = applied.chars;
            workingScene = applied.scene;
          }
        }

        // ── Step 2: Generate story content ──
        setStatusMsg(`第 ${iter + 1} 輪：${iter === 0 ? '基線' : '新設定'}生成中…`);
        const targetChar = workingChars.find(c => c.id === targetCharId)
          ?? workingChars[0];

        const historyWithNarrator = narratorInject
          ? [
              ...scene.history.slice(-10),
              { speakerId: 'narrator', speakerName: '旁白/事件', text: narratorInject, isNarrator: true },
            ]
          : scene.history.slice(-10);

        const sys = buildSystemPrompt({
          char: targetChar,
          scene: workingScene,
          act,
          characters: workingChars,
          relationships,
          lorebook,
          history: historyWithNarrator,
        });
        const usr = buildUserMessage({
          char: targetChar,
          scene: workingScene,
          act,
          history: historyWithNarrator,
        });
        const generated = await callGemini(key, sys, usr, 0.9);
        const fullGenerated = narratorInject
          ? `【注入旁白】${narratorInject}\n\n${generated}`
          : generated;

        // ── Step 3: Judge + next proposal (combined for iter 1+, plain judge for baseline) ──
        setStatusMsg(`第 ${iter + 1} 輪：評審評分中…`);

        let judgment;
        if (iter === 0) {
          // 基線用簡單 judge（不需要 next_proposal）
          const { system: jSys, user: jUser } = buildJudgePrompts(
            goal, fullGenerated, targetChar, workingScene,
          );
          const judgeRaw = await callGemini(key, jSys, jUser, 0.3);
          judgment = parseJSON(judgeRaw) ?? { score: 5, feedback: '評分解析失敗', issues: [], suggestions: [] };
        } else {
          // 合併呼叫：評分 + 同時提出下一輪建議（省 1 次 API call）
          const { system: cSys, user: cUser } = buildJudgeAndAgentPrompts(
            goal, fullGenerated, targetChar, workingScene,
            experiments, workingChars, workingScene,
          );
          const combinedRaw = await callGemini(key, cSys, cUser, 0.4);
          const combined = parseJSON(combinedRaw) ?? { score: 5, feedback: '評分解析失敗', issues: [], suggestions: [] };
          judgment = combined;
          pendingProposal = combined.next_proposal ?? null;
        }

        const score = Math.min(10, Math.max(0, Number(judgment.score) || 5));
        const kept = score > globalBest;
        const delta = score - prevScore;

        if (kept) {
          globalBest = score;
          bestChars = workingChars.map(c => ({ ...c }));
          bestScene = { ...workingScene };
          setBestScore(score);
          noImprovementStreak = 0;
        } else {
          workingChars = bestChars.map(c => ({ ...c }));
          workingScene = { ...bestScene };
          noImprovementStreak++;
        }
        prevScore = score;

        const entry = {
          iteration: iter + 1,
          action,
          proposal,
          narratorInject,
          generated: fullGenerated,
          score,
          delta,
          feedback: judgment.feedback ?? '',
          issues: judgment.issues ?? [],
          suggestions: judgment.suggestions ?? [],
          kept,
        };

        experiments.push(entry);
        setLog([...experiments]);
      } catch (err) {
        experiments.push({
          iteration: iter + 1,
          action: `實驗 ${iter + 1}（發生錯誤）`,
          proposal: null,
          generated: '',
          score: 0,
          delta: 0,
          feedback: err.message,
          issues: [],
          suggestions: [],
          kept: false,
        });
        setLog([...experiments]);
        noImprovementStreak++;
      }

      await new Promise(r => setTimeout(r, 400));
    }

    setStatusMsg('');
    setPhase('done');
  };

  const stop = () => {
    abortRef.current = true;
  };

  // Apply the best settings found to actual state
  const applyBest = () => {
    const bestEntry = [...log].reverse().find(e => e.kept);
    if (!bestEntry) { toast.warn('尚無比基線更好的結果可套用'); return; }

    // Reconstruct best settings by re-applying proposals up to best entry
    let chars = characters.map(c => ({ ...c }));
    let scn = { ...scene };

    log.forEach(e => {
      if (e.kept && e.proposal) {
        if (e.proposal.change_type === 'narrator_inject') return;
        const applied = applyChange(e.proposal, chars, scn);
        chars = applied.chars;
        scn = applied.scene;
      }
    });

    chars.forEach(c => {
      dispatch({ type: 'UPDATE_CHAR', id: c.id, changes: { currentState: c.currentState, speakingStyle: c.speakingStyle } });
    });
    dispatch({ type: 'UPDATE_SCENE', sceneId: scene.sceneId, changes: { setting: scn.setting, plotGoal: scn.plotGoal } });
    toast.success(`已套用最佳設定（最高分 ${bestScore.toFixed(1)}/10）到角色與場景！`);
  };

  // ─── Render ────────────────────────────────────────────────────────
  return (
    <Modal title="⚡ 自動優化故事生成引擎" onClose={onClose} wide>
      {phase === 'setup' && (
        <SetupPanel
          goal={goal} setGoal={setGoal}
          budget={budget} setBudget={setBudget}
          targetCharId={targetCharId} setTargetCharId={setTargetCharId}
          presentChars={presentChars}
          scene={scene}
          onStart={start}
        />
      )}
      {(phase === 'running' || phase === 'done') && (
        <RunPanel
          log={log}
          budget={budget}
          bestScore={bestScore}
          currentIter={currentIter}
          running={phase === 'running'}
          statusMsg={statusMsg}
          targetChar={presentChars.find(c => c.id === targetCharId)}
          onStop={stop}
          onApplyBest={applyBest}
          onReset={() => { setPhase('setup'); setLog([]); setBestScore(0); setCurrentIter(0); }}
        />
      )}
    </Modal>
  );
}

// ── Setup Panel ───────────────────────────────────────────────────────
function SetupPanel({ goal, setGoal, budget, setBudget, targetCharId, setTargetCharId, presentChars, scene, onStart }) {
  const BUDGETS = [3, 5, 8, 10];

  return (
    <div className="space-y-5">
      {/* Explanation banner */}
      <div className="bg-blue-950/50 border border-blue-800/40 rounded-xl p-4 text-sm text-blue-200 leading-relaxed">
        <p className="font-semibold mb-1 flex items-center gap-2">
          <FlaskConical size={15} /> autoresearch 模式
        </p>
        <p className="text-blue-300/80 text-sm">
          AI 智能體會在固定的「實驗預算」內，自主嘗試不同的優化方案（修改角色狀態、說話風格、場景目標等），
          由另一個「評審 AI」打分，分數提升則保留，否則回溯到最佳狀態，最後輸出完整實驗日誌。
        </p>
      </div>

      {/* Story Program (analogous to program.md) */}
      <div>
        <label className="text-[13px] text-stone-500 mb-1.5 block uppercase tracking-wider flex items-center gap-1">
          <Target size={12} /> 優化目標 (Story Program)
        </label>
        <textarea
          value={goal}
          onChange={e => setGoal(e.target.value)}
          rows={3}
          className="w-full bg-stone-100 border border-stone-200 rounded-xl px-3 py-2.5 text-sm text-stone-700 focus:outline-none focus:border-blue-500 resize-none leading-relaxed transition-colors"
          placeholder="描述你希望改進的方向，例如：對話應該更有張力、角色性格應更鮮明、劇情應更快推進到衝突…"
        />
      </div>

      {/* Target character */}
      <div>
        <label className="text-[13px] text-stone-500 mb-1.5 block uppercase tracking-wider">
          目標角色（優化時以此角色為主要評估對象）
        </label>
        <div className="flex flex-wrap gap-2">
          {presentChars.map(c => (
            <button
              key={c.id}
              onClick={() => setTargetCharId(c.id)}
              className={`px-3 py-1.5 rounded-full text-sm border transition-all
                ${targetCharId === c.id
                  ? 'bg-[#064e3b] border-[#065f46] text-[#f9fafb] shadow-sm'
                  : 'bg-stone-100 border-stone-200 text-stone-500 hover:border-stone-400'}`}
            >
              {c.name}
            </button>
          ))}
          {presentChars.length === 0 && (
            <p className="text-stone-600 text-sm">場景中沒有在場角色，請先在場景設定中選擇</p>
          )}
        </div>
      </div>

      {/* Budget selector */}
      <div>
        <label className="text-[13px] text-stone-500 mb-1.5 block uppercase tracking-wider flex items-center gap-1">
          <Zap size={12} /> 實驗預算（迭代次數）
        </label>
        <div className="flex gap-2">
          {BUDGETS.map(n => (
            <button
              key={n}
              onClick={() => setBudget(n)}
              className={`flex-1 py-2 rounded-xl border text-sm font-medium transition-all
                ${budget === n
                  ? 'bg-[#064e3b] border-[#065f46] text-[#f9fafb] shadow-sm'
                  : 'bg-stone-100 border-stone-200 text-stone-500 hover:border-stone-400'}`}
            >
              {n} 次
            </button>
          ))}
        </div>
        <p className="text-[13px] text-stone-600 mt-1.5">
          每次迭代約 2～4 秒（2 次 API 呼叫：內容生成 + 評審打分/提案合併），連續 3 輪無進步會自動停止
        </p>
      </div>

      {/* Scene info preview */}
      {scene && (
        <div className="bg-stone-100/80 border border-stone-200/40 rounded-xl p-3 text-sm text-stone-500">
          <p className="font-medium text-stone-700 mb-1">當前場景：{scene.title}</p>
          <p className="truncate">設定：{scene.setting || '（未設定）'}</p>
          <p className="truncate">目標：{scene.plotGoal || '（未設定）'}</p>
        </div>
      )}

      <button
        onClick={onStart}
        disabled={!targetCharId || !scene || !goal.trim()}
        className="w-full py-3 bg-[#064e3b] hover:bg-[#065f46] disabled:bg-stone-200 disabled:text-stone-400 text-[#f9fafb] rounded-xl font-semibold flex items-center justify-center gap-2 transition-colors text-sm shadow-sm"
      >
        <Play size={15} /> 啟動自動優化引擎
      </button>
    </div>
  );
}

// ── Run Panel ─────────────────────────────────────────────────────────
function RunPanel({ log, budget, bestScore, currentIter, running, statusMsg, onStop, onApplyBest, onReset }) {
  const progress = (currentIter / budget) * 100;
  const bestEntry = [...log].reverse().find(e => e.kept);

  return (
    <div className="space-y-4">
      {/* Progress bar + status */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            {running ? (
              <>
                <div className="w-2 h-2 bg-blue-400 rounded-full animate-pulse" />
                <span className="text-sm text-stone-700">
                  {statusMsg || `第 ${currentIter}/${budget} 輪…`}
                </span>
              </>
            ) : (
              <span className="text-sm text-stone-700 font-medium">
                ✓ 優化完成（{log.length} 輪實驗）
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Trophy size={14} className="text-amber-400" />
            <span className="text-amber-400 font-bold tabular-nums">
              {bestScore.toFixed(1)}/10
            </span>
          </div>
        </div>
        <div className="w-full bg-stone-100 rounded-full h-2">
          <div
            className="bg-blue-500 h-2 rounded-full transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="flex justify-between text-sm text-stone-600 mt-1">
          <span>基線</span>
          <span>{currentIter}/{budget} 實驗</span>
        </div>
      </div>

      {/* Control buttons */}
      <div className="flex gap-2">
        {running ? (
          <button
            onClick={onStop}
            className="flex-1 py-2 bg-red-800/50 hover:bg-red-700/50 border border-red-700/50 text-red-300 rounded-xl text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <Square size={13} /> 停止
          </button>
        ) : (
          <>
            <button
              onClick={onApplyBest}
              disabled={!bestEntry}
              className="flex-1 py-2 bg-[#064e3b] hover:bg-[#065f46] disabled:bg-stone-200 disabled:text-stone-400 text-[#f9fafb] rounded-xl text-sm flex items-center justify-center gap-2 transition-colors font-medium shadow-sm"
            >
              <CheckCheck size={13} /> 套用最佳設定
            </button>
            <button
              onClick={onReset}
              className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-500 rounded-xl text-sm flex items-center justify-center gap-1.5 transition-colors border border-stone-200"
            >
              <RotateCcw size={13} /> 重設
            </button>
          </>
        )}
      </div>

      {/* Experiment log */}
      <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
        {log.length === 0 && (
          <div className="text-center text-stone-600 text-sm py-8">等待第一輪實驗結果…</div>
        )}
        {[...log].reverse().map(entry => (
          <ExperimentEntry key={entry.iteration} entry={entry} />
        ))}
      </div>
    </div>
  );
}

// ── Experiment Log Entry ──────────────────────────────────────────────
function ExperimentEntry({ entry }) {
  const [expanded, setExpanded] = useState(false);

  const isBaseline = entry.iteration === 1;
  const DeltaIcon = entry.delta > 0.2
    ? TrendingUp : entry.delta < -0.2
    ? TrendingDown : Minus;
  const deltaColor = entry.delta > 0.2
    ? 'text-emerald-400' : entry.delta < -0.2
    ? 'text-red-400' : 'text-stone-500';

  const scoreColor = entry.score >= 8
    ? 'bg-emerald-900/60 text-emerald-300 border-emerald-700/40'
    : entry.score >= 6
    ? 'bg-amber-900/60 text-amber-300 border-amber-700/40'
    : 'bg-stone-100 text-stone-500 border-stone-200/40';

  return (
    <div className={`rounded-xl border transition-colors ${
      entry.kept
        ? 'bg-emerald-950/30 border-emerald-800/40'
        : isBaseline
        ? 'bg-stone-100/80 border-stone-200/40'
        : 'bg-stone-100/20 border-stone-200/30'
    }`}>
      <div
        className="flex items-center gap-2 px-3 py-2.5 cursor-pointer"
        onClick={() => setExpanded(v => !v)}
      >
        {/* Iteration badge */}
        <span className={`text-sm font-bold w-6 text-center rounded px-1 py-0.5 shrink-0
          ${isBaseline ? 'bg-stone-200 text-stone-600' : entry.kept ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-500'}`}>
          {isBaseline ? 'BL' : `#${entry.iteration}`}
        </span>

        {/* Action */}
        <span className="flex-1 min-w-0 text-sm text-stone-700 truncate">{entry.action}</span>

        {/* Delta */}
        {!isBaseline && (
          <span className={`flex items-center gap-0.5 text-sm shrink-0 ${deltaColor}`}>
            <DeltaIcon size={11} />
            {Math.abs(entry.delta).toFixed(1)}
          </span>
        )}

        {/* Score */}
        <span className={`text-sm font-bold px-2 py-0.5 rounded-full border shrink-0 tabular-nums ${scoreColor}`}>
          {entry.score.toFixed(1)}
        </span>

        {/* Kept badge */}
        <span className={`text-sm px-1.5 py-0.5 rounded-full shrink-0
          ${entry.kept ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-500'}`}>
          {entry.kept ? '✓ 保留' : '✗ 捨棄'}
        </span>

        {/* Expand */}
        {expanded ? <ChevronDown size={13} className="text-stone-500 shrink-0" /> : <ChevronRight size={13} className="text-stone-500 shrink-0" />}
      </div>

      {expanded && (
        <div className="px-3 pb-3 space-y-2 border-t border-stone-200/30 pt-2">
          {/* Feedback */}
          <p className="text-sm text-stone-700">
            <span className="text-stone-500">評審：</span>{entry.feedback}
          </p>

          {/* Issues */}
          {entry.issues?.length > 0 && (
            <div className="text-[13px] text-stone-500">
              <span className="text-stone-500">問題：</span>
              {entry.issues.join('、')}
            </div>
          )}

          {/* Suggestions */}
          {entry.suggestions?.length > 0 && (
            <div className="text-[13px] text-stone-500">
              <span className="text-stone-500">建議：</span>
              {entry.suggestions.join('、')}
            </div>
          )}

          {/* Proposal detail */}
          {entry.proposal?.change_type && (
            <div className="text-[13px] bg-white/85 rounded-lg p-2 border border-stone-200/30">
              <span className="text-stone-500">智能體推理：</span>
              <span className="text-stone-500">{entry.proposal.reasoning}</span>
              <br />
              <span className="text-stone-500">修改類型：</span>
              <span className="text-blue-400">{entry.proposal.change_type}</span>
              {entry.proposal.new_value && (
                <>
                  <br />
                  <span className="text-stone-500">新值：</span>
                  <span className="text-stone-700">「{entry.proposal.new_value.slice(0, 80)}{entry.proposal.new_value.length > 80 ? '…' : ''}」</span>
                </>
              )}
            </div>
          )}

          {/* Generated content */}
          {entry.generated && (
            <div className="bg-white/90 border border-stone-200/30 rounded-lg p-3">
              <p className="text-[13px] text-stone-500 mb-1">生成內容：</p>
              <p className="text-sm text-stone-700 leading-6 whitespace-pre-wrap">
                {entry.generated.slice(0, 400)}{entry.generated.length > 400 ? '…' : ''}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
