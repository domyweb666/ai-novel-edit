import { getEmbedding } from './api';

/**
 * 計算兩個向量的餘弦相似度 (Cosine Similarity)
 * 分數範圍從 -1 (完全相反) 到 1 (完全相同)
 */
export function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  if (vecA.length !== vecB.length) return 0;
  
  let dotProduct = 0.0;
  let normA = 0.0;
  let normB = 0.0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * 尋找最匹配的世界觀條目 (Lorebook)
 * 傳入一段文字，自動產生 Embedding 並與目前的 lorebook_entries 比對
 * @param {string} apiKey Gemini API Key
 * @param {string} contextText 要比對的上下文 (例如場景環境或近期對話)
 * @param {Array} lorebookEntries 所有的世界觀條目
 * @param {number} topK 要取出的前幾名數量
 * @param {function} updateLorebookEmbedding 若條目缺 embedding，會回調此函數儲存
 */
export async function retrieveRelevantLore(apiKey, contextText, lorebookEntries, topK = 3, updateLorebookEmbedding = null) {
  if (!apiKey || !contextText || !lorebookEntries || lorebookEntries.length === 0) return [];

  try {
    // 1. 取得上下文的 Embedding
    const contextVec = await getEmbedding(apiKey, contextText);
    if (!contextVec || contextVec.length === 0) return [];

    const scoredEntries = [];

    // 2. 確保每個短文本/世界觀都有 Embedding
    for (let entry of lorebookEntries) {
      let vec = entry.embedding;
      
      // 若該條目從未生成過 Embedding，或是內容改變了導致舊的失效，則重新生成
      // 為節省成本，我們利用 (entry.content.length) 或者透過 store 統一維護
      if (!vec || vec.length === 0) {
        // 忽略沒有內容的條目
        // 註：lorebook 實際欄位是 keyword / description（見 store.js addLorebook），
        // 舊版誤用 title / content 導致對 "undefined undefined" 算相似度、RAG 整個失效。
        const textToEmbed = `${entry.keyword || ''} ${entry.description || ''}`.trim();
        if (!textToEmbed) continue;

        try {
          // 為避免 429 (Too Many Requests)，每個生成的 Embedding 請求之間加入 250ms 的短暫延遲
          await new Promise(r => setTimeout(r, 250));
          console.log(`[RAG] Generating embedding for lorebook entry: ${entry.keyword}`);
          vec = await getEmbedding(apiKey, textToEmbed);
          
          // 若有提供回調，保存此 Embedding 到資料庫，避免下次重新呼叫
          if (updateLorebookEmbedding) {
            updateLorebookEmbedding(entry.id, vec);
          }
        } catch (e) {
          console.error("Lorebook embedding failed for:", entry.title, e);
          continue;
        }
      }

      if (vec && vec.length > 0) {
        const score = cosineSimilarity(contextVec, vec);
        scoredEntries.push({ ...entry, score });
      }
    }

    // 3. 排序並返回 TopK (高到低)
    scoredEntries.sort((a, b) => b.score - a.score);
    return scoredEntries.slice(0, topK);

  } catch (err) {
    console.warn("RAG retrieval failed:", err);
    return [];
  }
}
