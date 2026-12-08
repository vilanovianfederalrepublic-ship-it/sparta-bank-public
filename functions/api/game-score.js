import {json,normalizeCode,schema,ensureTables,award} from '../_lib.js';

function rewardForMilestone(m){
 return m===5000?50:10;
}

export async function onRequestGet({request,env}){
 if(!env.DB)return json({error:'Server is not configured.'},503);
 const code=normalizeCode(new URL(request.url).searchParams.get('code'));
 if(!code)return json({error:'Missing code.'},400);
 try{
  const s=await schema(env);
  const u=await env.DB.prepare(`SELECT "${s.code}" AS c FROM users WHERE lower("${s.code}")=? LIMIT 1`).bind(code).first();
  if(!u)return json({error:'Account not found.'},404);
  await ensureTables(env);
  const c=normalizeCode(u.c);
  const row=await env.DB.prepare('SELECT highscore FROM game_scores WHERE code=?').bind(c).first();
  return json({highscore:Number(row?.highscore)||0});
 }catch(e){return json({error:e.message},503)}
}

export async function onRequestPost({request,env}){
 if(!env.DB)return json({error:'Server is not configured.'},503);
 let b;try{b=await request.json()}catch{return json({error:'Invalid request.'},400)}
 const code=normalizeCode(b?.code),score=Number(b?.score);
 if(!code||!Number.isSafeInteger(score)||score<0||score>1000000)return json({error:'Invalid score.'},400);
 try{
  const s=await schema(env);
  const u=await env.DB.prepare(`SELECT "${s.code}" AS c FROM users WHERE lower("${s.code}")=? LIMIT 1`).bind(code).first();
  if(!u)return json({error:'Account not found.'},404);
  await ensureTables(env);
  const c=normalizeCode(u.c);

  const prevRow=await env.DB.prepare('SELECT highscore FROM game_scores WHERE code=?').bind(c).first();
  const prevHigh=Number(prevRow?.highscore)||0;

  await env.DB.prepare('INSERT INTO game_scores(code,highscore,updated_at) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET highscore=MAX(highscore,excluded.highscore),updated_at=excluded.updated_at')
   .bind(c,score,new Date().toISOString()).run();

  if(score>=200)await award(env,c,'dino_boss');
  if(score>=400)await award(env,c,'cactus_destroyer');
  if(score>=700)await award(env,c,'the_dinosaur');

  // Calculate milestone payouts (1000->10, 2000->10, 3000->10, 4000->10, 5000->50; 0 above 5000)
  const milestones=[1000,2000,3000,4000,5000];
  let reward=0;
  for(const m of milestones){
   if(score>=m&&prevHigh<m){
    reward+=rewardForMilestone(m);
   }
  }

  if(reward>0){
   await env.DB.prepare(`UPDATE users SET "${s.balance}"="${s.balance}"+? WHERE lower("${s.code}")=?`).bind(reward,c).run();
  }

  const row=await env.DB.prepare('SELECT highscore FROM game_scores WHERE code=?').bind(c).first();
  return json({highscore:Number(row?.highscore)||0,reward});
 }catch(e){return json({error:e.message},503)}
}