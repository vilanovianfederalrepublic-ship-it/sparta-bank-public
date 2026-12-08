import {json,schema,ensureTables} from '../_lib.js';

export async function onRequestGet({env}){
 if(!env.DB)return json({error:'Server is not configured.'},503);
 try{
  const s=await schema(env);
  await ensureTables(env);
  const rows=await env.DB.prepare(`
   SELECT u."${s.name}" AS name,
          u."${s.balance}" AS balance,
          COALESCE(g.highscore, 0) AS highscore
   FROM users u
   LEFT JOIN game_scores g ON lower(trim(u."${s.code}")) = g.code
   ORDER BY CAST(u."${s.balance}" AS REAL) DESC
  `).all();
  return json({
   players:(rows.results||[]).map(x=>({
    name:String(x.name),
    balance:Number(x.balance)||0,
    highscore:Number(x.highscore)||0
   }))
  });
 }catch(e){return json({error:'Could not load leaderboard.'},503)}
}