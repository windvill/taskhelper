// Vercel 서버리스 함수: 사전배송목록 사진 → 배송 예정 JSON
// Vercel 프로젝트 설정 > Environment Variables 에 ANTHROPIC_API_KEY 를 넣는다. (코드·저장소에 키 금지)

const PROMPT = `이 사진은 가구 배송 기사가 받은 "사전배송목록"이다.
사진에 보이는 배송 건을 모두 읽어서 JSON 배열만 출력하라. 설명은 쓰지 마라.
각 원소: {"c":"고객 이름","a":"주소","ph":"전화번호(여러 개면 쉼표) 또는 빈 문자열","p":"제품명","q":수량,"fl":층수 또는 null,"w":"운송장번호","on":"주문번호 또는 빈 문자열","t":"배송 시간 또는 빈 문자열","m":"특이사항 또는 빈 문자열"}
읽을 수 없는 칸은 빈 문자열로 둔다. 추측해서 채우지 마라.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ error: '사진 읽기는 아직 준비 중이에요 (API 키 필요) — [직접 추가]로 넣어 주세요' });

  const { image, mediaType } = req.body || {};
  if (!image) return res.status(400).json({ error: 'image(base64) 필요' });

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.OCR_MODEL || 'claude-sonnet-5-5',
      max_tokens: 4000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType || 'image/jpeg', data: image } },
          { type: 'text', text: PROMPT },
        ],
      }],
    }),
  });

  if (!r.ok) return res.status(502).json({ error: 'Claude API 오류', detail: await r.text() });
  const out = await r.json();
  const text = (out.content || []).map(b => b.text || '').join('');
  const m = text.match(/\[[\s\S]*\]/);
  try {
    return res.status(200).json({ rows: m ? JSON.parse(m[0]) : [] });
  } catch {
    return res.status(200).json({ rows: [], raw: text });
  }
}

export const config = { api: { bodyParser: { sizeLimit: '8mb' } } };
