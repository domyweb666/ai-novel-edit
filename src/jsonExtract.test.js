import { describe, it, expect } from 'vitest';
import { extractJsonObject, repairJsonText, parseModelJsonObject } from './jsonExtract';

describe('extractJsonObject', () => {
  it('取出純 JSON', () => {
    expect(extractJsonObject('{"a":1}')).toBe('{"a":1}');
  });

  it('略過 ```json 圍欄', () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(extractJsonObject('```\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it('略過前後閒聊文字', () => {
    expect(extractJsonObject('好的，以下是結果：{"ok":true} 希望有幫助')).toBe('{"ok":true}');
  });

  it('字串值裡的大括號與引號不會干擾配對', () => {
    const raw = '{"text":"他說：\\"你好{朋友}\\"","n":1}';
    expect(extractJsonObject(raw)).toBe(raw);
  });

  it('巢狀物件取最外層', () => {
    const raw = '{"a":{"b":{"c":1}}}';
    expect(extractJsonObject(raw)).toBe(raw);
  });

  it('沒有 JSON 時回 null', () => {
    expect(extractJsonObject('完全沒有物件')).toBeNull();
    expect(extractJsonObject('')).toBeNull();
    expect(extractJsonObject(null)).toBeNull();
    expect(extractJsonObject(undefined)).toBeNull();
  });

  it('括號沒閉合時回 null', () => {
    expect(extractJsonObject('{"a":1')).toBeNull();
  });
});

describe('repairJsonText', () => {
  it('移除尾隨逗號（含巢狀）', () => {
    expect(repairJsonText('{"a":1,}')).toBe('{"a":1}');
    expect(repairJsonText('{"a":[1,2,],}')).toBe('{"a":[1,2]}');
  });

  it('彎引號換成直引號', () => {
    expect(repairJsonText('{“a”:1}')).toBe('{"a":1}');
  });
});

describe('parseModelJsonObject', () => {
  it('標準 JSON 直接解析', () => {
    expect(parseModelJsonObject('{"ok":true,"issues":[]}')).toEqual({ ok: true, issues: [] });
  });

  it('模型輸出帶圍欄 + 尾隨逗號也能救回', () => {
    const raw = '```json\n{"state":"疲憊","event":"目擊意外","drift":"",}\n```';
    expect(parseModelJsonObject(raw)).toEqual({ state: '疲憊', event: '目擊意外', drift: '' });
  });

  it('救不回來時回 null 而不是丟例外', () => {
    expect(parseModelJsonObject('{"a": 這不是JSON}')).toBeNull();
    expect(parseModelJsonObject('沒有物件')).toBeNull();
  });
});
