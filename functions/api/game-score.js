import {json,normalizeCode,schema,ensureTables,award} from '../_lib.js';
export async function onRequestGet({request,env}){
 if(!env.DB)return json({error:'Server is not configured.'},503);
 const code=normalizeCode(new URL(request.url).searchParams.get('code'));
 if(!code)return json({error:'Missing code.'},400);
 try{const s=await schema(env);const u=await env.DB.prepare(`SELECT "${s.code}" AS c FROM users WHERE lower("${s.code}")=? LIMIT 1`).bind(code).first();if(!u)return json({error:'Account not found.'},404);await ensureTables(env);const c=normalizeCode(u.c);const row=await env.DB.prepare('SELECT highscore FROM game_scores WHERE code=?').bind(c).first();return json({highscore:Number(row?.highscore)||0})}catch(e){return json({error:e.message},503)}
}
export async function onRequestPost({request,env}){
 if(!env.DB)return json({error:'Server is not configured.'},503);
 let b;try{b=await request.json()}catch{return json({error:'Invalid request.'},400)}
 const code=normalizeCode(b?.code),score=Number(b?.score);
 if(!code||!Number.isSafeInteger(score)||score<0||score>1000000)return json({error:'Invalid score.'},400);
 try{
  const s=await schema(env);const u=await env.DB.prepare(`SELECT "${s.code}" AS c FROM users WHERE lower("${s.code}")=? LIMIT 1`).bind(code).first();if(!u)return json({error:'Account not found.'},404);
  await ensureTables(env);const c=normalizeCode(u.c);
  await env.DB.prepare('INSERT INTO game_scores(code,highscore,updated_at) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET highscore=MAX(highscore,excluded.highscore),updated_at=excluded.updated_at').bind(c,score,new Date().toISOString()).run();
  if(score>=200)await award(env,c,'dino_boss');
  if(score>=400)await award(env,c,'cactus_destroyer');
  if(score>=700)await award(env,c,'the_dinosaur');
  const row=await env.DB.prepare('SELECT highscore FROM game_scores WHERE code=?').bind(c).first();
  return json({highscore:Number(row?.highscore)||0});
 }catch(e){return json({error:e.message},503)}
}
