const API = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000').replace(/\/$/, '');
export function getToken(){ return localStorage.getItem('commerce_token'); }
export function setSession(token,user){ if(token) localStorage.setItem('commerce_token',token); if(user) localStorage.setItem('commerce_user',JSON.stringify(user)); }
export function clearSession(){ localStorage.removeItem('commerce_token'); localStorage.removeItem('commerce_user'); }
export function getUser(){ try{return JSON.parse(localStorage.getItem('commerce_user')||'null')}catch{return null} }
export async function api(path, options={}) {
  const headers={ 'Content-Type':'application/json', ...(options.headers||{}) };
  const token=getToken(); if(token) headers.Authorization='Bearer '+token;
  const response=await fetch(API+path,{...options,headers});
  const body=await response.json().catch(()=>({message:'Unexpected server response'}));
  if(!response.ok) throw new Error(body.message || 'Request failed');
  return body;
}