import React, { useMemo, useState } from 'react';
import { Sparkles, Wand2 } from 'lucide-react';
import { Modal } from './Modals';
import { useNovel } from './context';
import { useNovelStore } from './store';
import { callLLM, PLANNING_MODEL, isClaudeReady } from './api';
import { toast } from './Toast';

function parseJSONSafe(raw) {
  try {
    const cleaned = raw.replace(/```json\s*/g, '').replace(/```/g, '').trim();
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

export function CharacterCoachModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { characters } = state;
  const [charId, setCharId] = useState(characters[0]?.id ?? '');
  const [brief, setBrief] = useState('');
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState(null);

  const char = useMemo(() => characters.find(c => c.id === charId), [characters, charId]);

  const generate = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!char) { toast.warn('請先選擇角色'); return; }
    if (!brief.trim()) { toast.warn('請先輸入你想討論的角色方向'); return; }
    setLoading(true);
    try {
      const system = `你是小說角色設計教練。請根據作者描述，生成可直接填入角色欄位的建議。
輸出純 JSON：
{
  "name":"角色名稱",
  "background":"背景設定（80-180字）",
  "corePersonality":"核心性格（40-100字）",
  "currentState":"當前狀態（30-80字）",
  "speakingStyle":"說話風格（40-100字）",
  "hiddenSide":"隱藏面（40-100字）",
  "pastExperience":"關鍵經歷（40-100字）",
  "knownFacts":["角色自己確定知道的事1","事2"],
  "secretFacts":["角色知道但不說的秘密1"],
  "falseBeliefs":["角色誤以為是真的1"]
}
請避免空泛詞，具體、可演出、可進入情節。`;
      const user = `現有角色資料：
名稱：${char.name}
背景：${char.background}
核心性格：${char.corePersonality}
當前狀態：${char.currentState}
說話風格：${char.speakingStyle}

作者需求：
${brief}

請輸出 JSON：`;
      const raw = await callLLM(system, user, PLANNING_MODEL);
      const parsed = parseJSONSafe(raw);
      if (!parsed) {
        toast.error('AI 回傳格式無法解析，請再試一次。');
        return;
      }
      setSuggestion(parsed);
    } catch (e) {
      toast.error('生成失敗：' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const apply = () => {
    if (!char || !suggestion) return;
    dispatch({
      type: 'UPDATE_CHAR',
      id: char.id,
      changes: {
        name: suggestion.name || char.name,
        background: suggestion.background || char.background,
        corePersonality: suggestion.corePersonality || char.corePersonality,
        currentState: suggestion.currentState || char.currentState,
        speakingStyle: suggestion.speakingStyle || char.speakingStyle,
        knownFacts: Array.isArray(suggestion.knownFacts) ? suggestion.knownFacts : (char.knownFacts ?? []),
        secretFacts: Array.isArray(suggestion.secretFacts) ? suggestion.secretFacts : (char.secretFacts ?? []),
        falseBeliefs: Array.isArray(suggestion.falseBeliefs) ? suggestion.falseBeliefs : (char.falseBeliefs ?? []),
      },
    });

    // 過去這兩欄生成後被丟掉；改為真正落地：關鍵經歷 → 遭遇事件；隱藏面 → 併入秘密
    const store = useNovelStore.getState();
    const now = new Date().toISOString();
    if (suggestion.pastExperience?.trim()) {
      store.appendCharEvent(char.id, { ts: now, sceneId: null, sceneTitle: '背景設定', text: suggestion.pastExperience.trim() });
    }
    if (suggestion.hiddenSide?.trim()) {
      const base = Array.isArray(suggestion.secretFacts) ? suggestion.secretFacts : (char.secretFacts ?? []);
      const secrets = [...base];
      if (!secrets.includes(suggestion.hiddenSide.trim())) secrets.push(suggestion.hiddenSide.trim());
      store.updateChar(char.id, { secretFacts: secrets });
    }
    toast.success('已套用角色建議（含關鍵經歷 → 遭遇事件、隱藏面 → 秘密）。');
  };

  return (
    <Modal title="角色描寫助手" onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-1">
            <label className="block text-sm text-stone-500 mb-1">選擇角色</label>
            <select
              value={charId}
              onChange={e => setCharId(e.target.value)}
              className="w-full bg-stone-100 border border-stone-200 rounded px-2 py-2 text-sm text-stone-700"
            >
              {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm text-stone-500 mb-1">你想要的角色方向（可用自然語言）</label>
            <textarea
              value={brief}
              onChange={e => setBrief(e.target.value)}
              rows={3}
              placeholder="例如：我想要她表面溫柔，實際上非常控制狂；幼年被拋棄造成強烈不安全感..."
              className="w-full bg-stone-100 border border-stone-200 rounded px-3 py-2 text-sm text-stone-700"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={generate}
            disabled={loading}
            className="px-3 py-2 bg-[#064e3b] hover:bg-[#065f46] text-[#f9fafb] rounded-xl text-sm disabled:opacity-40 inline-flex items-center gap-2 shadow-sm"
          >
            {loading ? <Sparkles size={14} className="animate-spin" /> : <Wand2 size={14} />}
            產生角色建議
          </button>
          {suggestion && (
            <button
              onClick={apply}
              className="px-3 py-2 bg-[#064e3b] hover:bg-[#065f46] text-[#f9fafb] rounded-xl text-sm shadow-sm"
            >
              一鍵套用到角色欄位
            </button>
          )}
        </div>

        {suggestion && (
          <div className="bg-stone-50/95 border border-stone-200 rounded p-3 text-sm space-y-2">
            <div><span className="text-stone-500">名稱：</span>{suggestion.name}</div>
            <div><span className="text-stone-500">背景：</span>{suggestion.background}</div>
            <div><span className="text-stone-500">核心性格：</span>{suggestion.corePersonality}</div>
            <div><span className="text-stone-500">當前狀態：</span>{suggestion.currentState}</div>
            <div><span className="text-stone-500">說話風格：</span>{suggestion.speakingStyle}</div>
            <div><span className="text-stone-500">隱藏面：</span>{suggestion.hiddenSide}</div>
            <div><span className="text-stone-500">關鍵經歷：</span>{suggestion.pastExperience}</div>
          </div>
        )}
      </div>
    </Modal>
  );
}

