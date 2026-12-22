// A move in an online game: checked against the rules of chess here, then
// recorded (with the clocks) by the database function apply_move.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { Chess } from 'npm:chess.js@1.4.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) return json({ error: 'auth' }, 401);

  const b = await req.json().catch(() => ({}));
  const gameId = Number(b.game_id);
  const ply = Number(b.ply);
  const uci = typeof b.uci === 'string' ? b.uci : '';
  if (!gameId || !Number.isInteger(ply) || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return json({ error: 'bad_request' }, 400);

  const { data: g } = await db.from('games').select('status, ply, san_moves, white_id, black_id').eq('id', gameId).single();
  if (!g) return json({ error: 'no_game' }, 404);
  if (g.status !== 'active') return json({ error: 'over' });
  if (g.ply !== ply) return json({ error: 'stale' });

  // replay the game, so that repetition and the 50-move rule are known
  const chess = new Chess();
  for (const san of g.san_moves as string[]) chess.move(san);
  const me = u.user.id;
  if ((chess.turn() === 'w' ? g.white_id : g.black_id) !== me) return json({ error: 'not_your_turn' });
  let mv;
  try {
    mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' });
  } catch {
    return json({ error: 'illegal' });
  }

  let result: string | null = null;
  let term: string | null = null;
  if (chess.isCheckmate()) {
    result = chess.turn() === 'w' ? '0-1' : '1-0';
    term = 'checkmate';
  } else if (chess.isStalemate()) {
    result = '1/2-1/2';
    term = 'stalemate';
  } else if (chess.isInsufficientMaterial()) {
    result = '1/2-1/2';
    term = 'insufficient';
  } else if (chess.isThreefoldRepetition()) {
    result = '1/2-1/2';
    term = 'repetition';
  } else if (chess.isDrawByFiftyMoves()) {
    result = '1/2-1/2';
    term = 'fifty moves';
  }

  const { data, error } = await db.rpc('apply_move', {
    p_game: gameId,
    p_user: me,
    p_ply: ply,
    p_uci: mv.lan,
    p_san: mv.san,
    p_fen: chess.fen(),
    p_end_result: result,
    p_end_term: term,
  });
  if (error) return json({ error: 'failed' }, 500);
  return json(data);
});
