import {json,schema} from '../_lib.js';
export async function onRequestGet({env}){
 if(!env.DB)return json({error:'Server is not configured.'},503);
 try{const s=await schema(env);const rows=await env.DB.prepare(`SELECT "${s.name}" AS name,"${s.balance}" AS balance FROM users ORDER BY CAST("${s.balance}" AS REAL) DESC`).all();return json({players:(rows.results||[]).map(x=>({name:String(x.name),balance:Number(x.balance)||0}))})}
 catch(e){return json({error:'Could not load leaderboard.'},503)}
}
