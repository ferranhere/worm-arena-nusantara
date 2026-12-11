// Worm Arena Nusantara - Account/Progression/Economy/Social/Rewards module
// Structured as a single module exposing window.WASystems.
// Modes: "supabase" (when configured) or "demo_local" (localStorage).
(function () {
  'use strict';

  const CFG = window.WORM_ARENA_CONFIG || {};
  const STORAGE_KEY = 'worm_arena_demo_v1';
  const SESSION_KEY = 'worm_arena_demo_session_v1';
  const nowISO = () => new Date().toISOString();
  const todayUTC = () => new Date().toISOString().slice(0, 10); // server-like in supabase; local fallback uses local date string
  const todayLocal = () => {
    const d = new Date(); // demo mode only; UI will label as local-demo
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };
  const uid = () => 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const clamp = (n,a,b)=>Math.max(a,Math.min(b,n));
  const sleep = (ms)=>new Promise(r=>setTimeout(r,ms));

  const SHOP_CATALOG = {
    skins: [
      { id:'satria_merah', name:'Satria Merah', type:'skin', price:500, desc:'Skin karakter merah menyala. Tampilan gagah dan cepat.', color:'#ef4444', accent:'#fca5a5' },
      { id:'naga_hijau', name:'Naga Hijau', type:'skin', price:750, desc:'Skin naga hijau dengan aura neon.', color:'#22c55e', accent:'#86efac' },
      { id:'samudra_biru', name:'Samudra Biru', type:'skin', price:900, desc:'Skin biru laut dengan efek dingin.', color:'#38bdf8', accent:'#bae6fd' },
      { id:'nusantara_gold', name:'Nusantara Gold (Eksklusif)', type:'skin', price:0, desc:'Skin eksklusif hadiah Daily Reward hari ke-7.', color:'#fbbf24', accent:'#fde68a', rewardOnly:true }
    ],
    skills: [
      { id:'speed_boost', name:'Speed Boost', type:'skill', price:1200, desc:'Boost sedikit lebih efisien (hemat massa). Tidak pay-to-win.', effect:'boost_cost_-10%' },
      { id:'shield', name:'Shield', type:'skill', price:1500, desc:'Perisai awal 1x saat mulai match (mode tertentu).', effect:'start_shield_1' },
      { id:'magnet', name:'Magnet', type:'skill', price:1000, desc:'Magnet makanan sedikit lebih lama.', effect:'magnet_+10%' },
      { id:'double_exp', name:'Double EXP', type:'skill', price:1800, desc:'Bonus +20% EXP (bukan 2x, agar seimbang).', effect:'exp_+20%' }
    ]
  };
  const ALL_SHOP_ITEMS = [...SHOP_CATALOG.skins, ...SHOP_CATALOG.skills];
  const ITEM_BY_ID = Object.fromEntries(ALL_SHOP_ITEMS.map(i=>[i.type+':'+i.id,i]));

  const DAILY_REWARDS = [
    { day:1, coins:100, exp:0, skin:null, label:'100 Koin' },
    { day:2, coins:150, exp:0, skin:null, label:'150 Koin' },
    { day:3, coins:200, exp:0, skin:null, label:'200 Koin' },
    { day:4, coins:250, exp:0, skin:null, label:'250 Koin' },
    { day:5, coins:300, exp:0, skin:null, label:'300 Koin' },
    { day:6, coins:400, exp:0, skin:null, label:'400 Koin' },
    { day:7, coins:700, exp:0, skin:'nusantara_gold', label:'Skin Eksklusif Nusantara Gold + 700 Koin' }
  ];

  const LUCKY_PRIZES = [
    { code:'coins_50', label:'50 Koin', pct:35, coins:50, exp:0, skin:null, color:'#fbbf24' },
    { code:'coins_100', label:'100 Koin', pct:25, coins:100, exp:0, skin:null, color:'#f59e0b' },
    { code:'coins_150', label:'150 Koin', pct:15, coins:150, exp:0, skin:null, color:'#fde68a' },
    { code:'exp_50', label:'50 EXP', pct:10, coins:0, exp:50, skin:null, color:'#60a5fa' },
    { code:'exp_100', label:'100 EXP', pct:8, coins:0, exp:100, skin:null, color:'#818cf8' },
    { code:'skin_satria_merah', label:'Skin Satria Merah', pct:5, coins:0, exp:0, skin:'satria_merah', color:'#ef4444' },
    { code:'skin_naga_hijau', label:'Skin Naga Hijau', pct:2, coins:0, exp:0, skin:'naga_hijau', color:'#22c55e' }
  ];

  function expToNext(level){
    level = Math.max(1, Number(level)||1);
    return Math.max(100, Math.floor(100 * Math.pow(level, 1.6)));
  }

  function calcMatchRewards({score=0,kills=0,durationSec=0,isWin=false,mode='FFA',skillId=null}){
    score = Math.max(0, Math.floor(Number(score)||0));
    kills = Math.max(0, Math.floor(Number(kills)||0));
    durationSec = clamp(Math.floor(Number(durationSec)||0), 0, 7200);
    let exp = Math.max(5, Math.min(500, Math.floor(score * 0.8) + Math.floor(durationSec/15) + kills*8 + (isWin?40:10)));
    let coins = Math.max(5, Math.min(400, Math.floor(score * 0.25) + Math.floor(durationSec/30) + kills*5 + (isWin?30:5)));
    if (skillId === 'double_exp') exp = Math.min(600, Math.floor(exp * 1.2)); // balanced bonus
    return {exp, coins, score, kills, durationSec, isWin, mode};
  }

  function defaultProfile(overrides={}){
    return {
      id: overrides.id || uid(),
      player_code: (overrides.player_code || ('NUSA' + Math.random().toString(36).slice(2,7).toUpperCase())),
      username: overrides.username || 'Satria',
      avatar_url: overrides.avatar_url || '',
      level: 1, exp: 0, coins: 0, matches_played: 0, wins: 0, eliminations: 0,
      selected_skin_id: 'gundala', selected_skill_id: null,
      created_at: nowISO(), updated_at: nowISO(), last_seen: nowISO(),
      ...overrides
    };
  }

  function loadDemoDB(){
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { users: [], profiles: [], inventory: [], transactions: [], friends: [], daily_rewards: [], game_progress: [] };
      const db = JSON.parse(raw);
      db.users = db.users || []; db.profiles = db.profiles || []; db.inventory = db.inventory || [];
      db.transactions = db.transactions || []; db.friends = db.friends || []; db.daily_rewards = db.daily_rewards || []; db.game_progress = db.game_progress || [];
      return db;
    } catch(e){ return { users: [], profiles: [], inventory: [], transactions: [], friends: [], daily_rewards: [], game_progress: [] }; }
  }
  function saveDemoDB(db){ localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); }
  function getSession(){ try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } }
  function setSession(s){ if(s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); }

  // ---------- Demo adapter (local) ----------
  const Demo = {
    mode: 'demo_local',
    async init(){ return { ok:true }; },
    async getSessionUser(){
      const s = getSession(); if(!s) return null;
      const db = loadDemoDB();
      const profile = db.profiles.find(p=>p.id===s.userId) || null;
      return profile ? { user:{id:profile.id, email:s.email||''}, profile } : null;
    },
    async register({username,email,password,avatar_url}){
      username = String(username||'').trim();
      email = String(email||'').trim().toLowerCase();
      password = String(password||'');
      if(username.length < 3 || username.length > 16) throw new Error('Username harus 3-16 karakter.');
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Email tidak valid.');
      if(password.length < 6) throw new Error('Password minimal 6 karakter.');
      const db = loadDemoDB();
      if(db.users.find(u=>u.email===email)) throw new Error('Email sudah terdaftar (demo lokal).');
      if(db.profiles.find(p=>p.username.toLowerCase()===username.toLowerCase())) throw new Error('Username sudah dipakai.');
      const id = uid();
      db.users.push({ id, email, password_hash: 'DEMO_LOCAL_ONLY_NOT_SECURE', created_at: nowISO() }); // demo only; never used in supabase mode
      const profile = defaultProfile({ id, username, avatar_url: avatar_url||'' });
      db.profiles.push(profile);
      db.daily_rewards.push({ user_id:id, streak_day:0, last_claim_date:null, cycle_started_date:null, updated_at: nowISO() });
      saveDemoDB(db); setSession({ userId:id, email });
      return { user:{id,email}, profile };
    },
    async login({email,password}){
      email = String(email||'').trim().toLowerCase(); password = String(password||'');
      const db = loadDemoDB();
      const u = db.users.find(x=>x.email===email);
      if(!u || !password) throw new Error('Email/password salah (demo lokal).');
      // demo mode: password not securely verified against hash; acceptable only for local demo
      const profile = db.profiles.find(p=>p.id===u.id);
      if(!profile) throw new Error('Profil demo tidak ditemukan.');
      profile.last_seen = nowISO(); saveDemoDB(db); setSession({userId:u.id, email});
      return { user:{id:u.id,email}, profile };
    },
    async logout(){ setSession(null); return {ok:true}; },
    async fetchProfile(userId){ const db=loadDemoDB(); return db.profiles.find(p=>p.id===userId)||null; },
    async fetchInventory(userId){ const db=loadDemoDB(); return db.inventory.filter(i=>i.user_id===userId); },
    async fetchTransactions(userId){ const db=loadDemoDB(); return db.transactions.filter(t=>t.user_id===userId).sort((a,b)=>b.id-a.id).slice(0,30); },
    async fetchProgress(userId){ const db=loadDemoDB(); return db.game_progress.filter(g=>g.user_id===userId).sort((a,b)=>b.id-a.id).slice(0,20); },
    async updateProfile(userId, patch){
      const db=loadDemoDB(); const p=db.profiles.find(x=>x.id===userId); if(!p) throw new Error('Profil tidak ditemukan');
      if(patch.username){
        const nu=String(patch.username).trim();
        if(nu.length<3||nu.length>16) throw new Error('Username harus 3-16 karakter.');
        if(db.profiles.some(x=>x.id!==userId && x.username.toLowerCase()===nu.toLowerCase())) throw new Error('Username sudah dipakai.');
        p.username = nu;
      }
      if(patch.avatar_url !== undefined) p.avatar_url = String(patch.avatar_url||'').slice(0,300);
      if(patch.selected_skin_id !== undefined) p.selected_skin_id = patch.selected_skin_id;
      if(patch.selected_skill_id !== undefined) p.selected_skill_id = patch.selected_skill_id;
      p.updated_at = nowISO(); saveDemoDB(db); return p;
    },
    async recordMatchResult(userId, payload){
      const db=loadDemoDB(); const p=db.profiles.find(x=>x.id===userId); if(!p) throw new Error('Profil tidak ditemukan');
      const calc = calcMatchRewards({...payload, skillId: p.selected_skill_id});
      let level=p.level, expRem=p.exp + calc.exp, leveled=0, levelRewardCoins=0;
      while(expRem >= expToNext(level)){
        expRem -= expToNext(level); level++; leveled++; const bonus = 50 + level*10; levelRewardCoins += bonus;
        db.transactions.push({id:Date.now()+Math.random(), user_id:userId, kind:'levelup', coins_delta:bonus, exp_delta:0, meta:{level}, created_at:nowISO()});
      }
      p.exp = expRem; p.level = level; p.coins += calc.coins + levelRewardCoins;
      p.matches_played += 1; p.wins += calc.isWin?1:0; p.eliminations += calc.kills; p.last_seen = nowISO(); p.updated_at = nowISO();
      db.game_progress.push({id:Date.now()+Math.random(), user_id:userId, mode:calc.mode, score:calc.score, kills:calc.kills, duration_sec:calc.durationSec, is_win:calc.isWin, coins_earned:calc.coins+levelRewardCoins, exp_earned:calc.exp, created_at:nowISO()});
      db.transactions.push({id:Date.now()+Math.random(), user_id:userId, kind:'match', coins_delta:calc.coins, exp_delta:calc.exp, meta:{mode:calc.mode,score:calc.score,win:calc.isWin}, created_at:nowISO()});
      saveDemoDB(db);
      return {ok:true, exp_gained:calc.exp, coins_gained:calc.coins+levelRewardCoins, level, exp:expRem, next_exp:expToNext(level), levels_gained:leveled, total_coins:p.coins};
    },
    async purchaseItem(userId, itemType, itemId, price){
      const db=loadDemoDB(); const p=db.profiles.find(x=>x.id===userId); if(!p) throw new Error('Profil tidak ditemukan');
      const item = ITEM_BY_ID[itemType+':'+itemId]; if(!item) throw new Error('Item tidak dikenal.');
      if(item.rewardOnly) throw new Error('Item ini hanya bisa didapat dari reward.');
      if(Number(price)!==Number(item.price)) throw new Error('Harga tidak valid.');
      if(db.inventory.find(i=>i.user_id===userId && i.item_type===itemType && i.item_id===itemId)) throw new Error('Item sudah dimiliki.');
      if(p.coins < item.price) throw new Error('Koin tidak cukup.');
      p.coins -= item.price; p.updated_at = nowISO();
      db.inventory.push({id:Date.now()+Math.random(), user_id:userId, item_type:itemType, item_id:itemId, acquired_via:'shop', meta:{price:item.price}, created_at:nowISO()});
      db.transactions.push({id:Date.now()+Math.random(), user_id:userId, kind:'purchase', item_type:itemType, item_id:itemId, coins_delta:-item.price, exp_delta:0, meta:{price:item.price}, created_at:nowISO()});
      saveDemoDB(db); return {ok:true, coins:p.coins};
    },
    async claimDailyReward(userId){
      const db=loadDemoDB(); const p=db.profiles.find(x=>x.id===userId); if(!p) throw new Error('Profil tidak ditemukan');
      let dr = db.daily_rewards.find(x=>x.user_id===userId);
      if(!dr){ dr={user_id:userId, streak_day:0, last_claim_date:null, cycle_started_date:null, updated_at:nowISO()}; db.daily_rewards.push(dr); }
      const today = todayLocal(); // demo local mode uses local date (clearly labeled)
      if(dr.last_claim_date === today) throw new Error('Reward hari ini sudah diklaim.');
      const y = new Date(); y.setDate(y.getDate()-1);
      const yesterday = `${y.getFullYear()}-${String(y.getMonth()+1).padStart(2,'0')}-${String(y.getDate()).padStart(2,'0')}`;
      let newStreak = (dr.last_claim_date === yesterday) ? (dr.streak_day + 1) : 1;
      if(newStreak > 7) newStreak = 1;
      const reward = DAILY_REWARDS[newStreak-1];
      dr.streak_day = newStreak; dr.last_claim_date = today; dr.updated_at = nowISO();
      p.coins += reward.coins; p.exp += reward.exp; p.updated_at = nowISO();
      db.transactions.push({id:Date.now()+Math.random(), user_id:userId, kind:'daily', coins_delta:reward.coins, exp_delta:reward.exp, meta:{day:newStreak,label:reward.label}, created_at:nowISO()});
      if(reward.skin && !db.inventory.find(i=>i.user_id===userId && i.item_type==='skin' && i.item_id===reward.skin)){
        db.inventory.push({id:Date.now()+Math.random(), user_id:userId, item_type:'skin', item_id:reward.skin, acquired_via:'daily_reward', meta:{day:newStreak}, created_at:nowISO()});
      }
      saveDemoDB(db); return {ok:true, day:newStreak, coins:reward.coins, exp:reward.exp, skin:reward.skin, label:reward.label};
    },
    async getDailyStatus(userId){
      const db=loadDemoDB(); let dr = db.daily_rewards.find(x=>x.user_id===userId);
      const today = todayLocal();
      if(!dr) return {streak_day:0,last_claim_date:null,can_claim:true,today};
      return {streak_day:dr.streak_day||0,last_claim_date:dr.last_claim_date,can_claim: dr.last_claim_date !== today, today};
    },
    async spinLuckyWheel(userId){
      const db=loadDemoDB(); const p=db.profiles.find(x=>x.id===userId); if(!p) throw new Error('Profil tidak ditemukan');
      const last = db.transactions.filter(t=>t.user_id===userId && t.kind==='lucky_spin').sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0];
      if(last && (Date.now() - new Date(last.created_at).getTime()) < 24*3600*1000){
        const remainMs = 24*3600*1000 - (Date.now() - new Date(last.created_at).getTime());
        throw new Error('Spin gratis berikutnya belum tersedia. Sisa: ' + formatRemaining(remainMs));
      }
      const total = LUCKY_PRIZES.reduce((s,p)=>s+p.pct,0);
      let roll = Math.random()*total; let chosen = LUCKY_PRIZES[0];
      for(const pr of LUCKY_PRIZES){ roll -= pr.pct; if(roll <= 0){ chosen = pr; break; } }
      p.coins += chosen.coins; p.exp += chosen.exp; p.updated_at = nowISO();
      if(chosen.skin && !db.inventory.find(i=>i.user_id===userId && i.item_type==='skin' && i.item_id===chosen.skin)){
        db.inventory.push({id:Date.now()+Math.random(), user_id:userId, item_type:'skin', item_id:chosen.skin, acquired_via:'lucky_wheel', meta:{}, created_at:nowISO()});
      }
      db.transactions.push({id:Date.now()+Math.random(), user_id:userId, kind:'lucky_spin', coins_delta:chosen.coins, exp_delta:chosen.exp, meta:{prize:chosen.code,label:chosen.label}, created_at:nowISO()});
      saveDemoDB(db);
      return {ok:true, prize_code:chosen.code, label:chosen.label, coins:chosen.coins, exp:chosen.exp, skin:chosen.skin, odds:LUCKY_PRIZES.map(p=>({label:p.label,pct:p.pct}))};
    },
    async getLuckyStatus(userId){
      const db=loadDemoDB();
      const last = db.transactions.filter(t=>t.user_id===userId && t.kind==='lucky_spin').sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0];
      if(!last) return {can_spin:true, remaining_ms:0};
      const diff = Date.now() - new Date(last.created_at).getTime();
      const remain = Math.max(0, 24*3600*1000 - diff);
      return {can_spin: remain===0, remaining_ms:remain, last_spin:last.created_at};
    },
    async listFriends(userId){
      const db=loadDemoDB();
      const rels = db.friends.filter(f=>f.status==='accepted' && (f.requester_id===userId || f.addressee_id===userId));
      return rels.map(r=>{
        const otherId = r.requester_id===userId ? r.addressee_id : r.requester_id;
        const p = db.profiles.find(x=>x.id===otherId);
        return {relation_id:r.id, user_id:otherId, username:p?.username||'Unknown', player_code:p?.player_code||'-', avatar_url:p?.avatar_url||'', status:'offline', level:p?.level||1, selected_skin_id:p?.selected_skin_id||'gundala' };
      });
    },
    async listFriendRequests(userId){
      const db=loadDemoDB();
      const incoming = db.friends.filter(f=>f.status==='pending' && f.addressee_id===userId).map(r=>{
        const p=db.profiles.find(x=>x.id===r.requester_id);
        return {id:r.id, from_user_id:r.requester_id, username:p?.username||'Unknown', player_code:p?.player_code||'-', created_at:r.created_at};
      });
      const outgoing = db.friends.filter(f=>f.status==='pending' && f.requester_id===userId).map(r=>{
        const p=db.profiles.find(x=>x.id===r.addressee_id);
        return {id:r.id, to_user_id:r.addressee_id, username:p?.username||'Unknown', player_code:p?.player_code||'-', created_at:r.created_at};
      });
      return {incoming,outgoing};
    },
    async sendFriendRequest(userId, targetQuery){
      const db=loadDemoDB(); const q=String(targetQuery||'').trim().toLowerCase();
      if(!q) throw new Error('Masukkan username atau ID pemain.');
      const target = db.profiles.find(p=>p.username.toLowerCase()===q || (p.player_code||'').toLowerCase()===q);
      if(!target) throw new Error('Pemain tidak ditemukan.');
      if(target.id===userId) throw new Error('Tidak bisa menambah diri sendiri.');
      const existing = db.friends.find(f=>(f.requester_id===userId && f.addressee_id===target.id) || (f.requester_id===target.id && f.addressee_id===userId));
      if(existing){
        if(existing.status==='accepted') throw new Error('Sudah berteman.');
        if(existing.status==='pending') throw new Error('Permintaan pertemanan sudah ada.');
        existing.status='pending'; existing.requester_id=userId; existing.addressee_id=target.id; existing.updated_at=nowISO(); saveDemoDB(db); return {ok:true};
      }
      db.friends.push({id:Date.now()+Math.random(), requester_id:userId, addressee_id:target.id, status:'pending', created_at:nowISO(), updated_at:nowISO()});
      saveDemoDB(db); return {ok:true, target:target.username};
    },
    async respondFriendRequest(userId, requestId, accept){
      const db=loadDemoDB(); const r=db.friends.find(f=>f.id==requestId && f.addressee_id===userId);
      if(!r) throw new Error('Permintaan tidak ditemukan.');
      r.status = accept ? 'accepted':'rejected'; r.updated_at=nowISO(); saveDemoDB(db); return {ok:true};
    },
    async removeFriend(userId, relationId){
      const db=loadDemoDB(); const idx=db.friends.findIndex(f=>f.id==relationId && (f.requester_id===userId || f.addressee_id===userId));
      if(idx<0) throw new Error('Teman tidak ditemukan.'); db.friends.splice(idx,1); saveDemoDB(db); return {ok:true};
    },
    async searchPlayers(userId, query){
      const db=loadDemoDB(); const q=String(query||'').trim().toLowerCase(); if(!q) return [];
      return db.profiles.filter(p=>p.id!==userId && (p.username.toLowerCase().includes(q) || (p.player_code||'').toLowerCase().includes(q)))
        .slice(0,10).map(p=>({username:p.username, player_code:p.player_code, level:p.level, avatar_url:p.avatar_url}));
    }
  };
  function formatRemaining(ms){
    ms=Math.max(0,ms|0); const h=Math.floor(ms/3600000); const m=Math.floor((ms%3600000)/60000); const s=Math.floor((ms%60000)/1000);
    if(h>0) return `${h}j ${m}m`; if(m>0) return `${m}m ${s}d`; return `${s}d`;
  }

  // ---------- Supabase adapter ----------
  const Supa = {
    mode: 'supabase',
    client: null,
    async init(){
      if(!window.supabase || !window.supabase.createClient) throw new Error('Supabase JS belum dimuat.');
      this.client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession:true, autoRefreshToken:true } });
      return {ok:true};
    },
    async getSessionUser(){
      const { data: { session } } = await this.client.auth.getSession();
      if(!session || !session.user) return null;
      const profile = await this.fetchProfile(session.user.id);
      return { user: session.user, profile };
    },
    async register({username,email,password,avatar_url}){
      username = String(username||'').trim();
      if(username.length<3||username.length>16) throw new Error('Username harus 3-16 karakter.');
      const { data, error } = await this.client.auth.signUp({
        email: String(email||'').trim(),
        password: String(password||''),
        options: { data: { username, avatar_url: avatar_url||'' } }
      });
      if(error) throw error;
      // profile row created by trigger; may need a moment / or may not exist if email confirmation pending
      const user = data.user;
      let profile = null;
      if(user){
        // try ensure profile exists client-side fallback (insert own) if trigger not run due to config
        profile = await this.fetchProfile(user.id);
        if(!profile){
          const player_code = 'NUSA' + Math.random().toString(36).slice(2,7).toUpperCase();
          const ins = await this.client.from('profiles').insert({ id:user.id, username, avatar_url:avatar_url||'', player_code }).select().single();
          if(!ins.error) profile = ins.data;
          await this.client.from('daily_rewards').insert({user_id:user.id}).select().maybeSingle();
        }
      }
      return { user, profile, session: data.session };
    },
    async login({email,password}){
      const { data, error } = await this.client.auth.signInWithPassword({ email:String(email||'').trim(), password:String(password||'') });
      if(error) throw error;
      const profile = await this.fetchProfile(data.user.id);
      return { user:data.user, profile };
    },
    async logout(){ await this.client.auth.signOut(); return {ok:true}; },
    async fetchProfile(userId){
      const { data, error } = await this.client.from('profiles').select('*').eq('id', userId).maybeSingle();
      if(error) { console.warn('fetchProfile', error); return null; }
      return data;
    },
    async fetchInventory(userId){
      const { data, error } = await this.client.from('inventory').select('*').eq('user_id', userId).order('created_at',{ascending:false});
      if(error) throw error; return data||[];
    },
    async fetchTransactions(userId){
      const { data, error } = await this.client.from('transactions').select('*').eq('user_id', userId).order('created_at',{ascending:false}).limit(30);
      if(error) throw error; return data||[];
    },
    async fetchProgress(userId){
      const { data, error } = await this.client.from('game_progress').select('*').eq('user_id', userId).order('created_at',{ascending:false}).limit(20);
      if(error) throw error; return data||[];
    },
    async updateProfile(userId, patch){
      const safe = {};
      if(patch.username !== undefined) safe.username = String(patch.username).trim();
      if(patch.avatar_url !== undefined) safe.avatar_url = String(patch.avatar_url||'').slice(0,300);
      if(patch.selected_skin_id !== undefined) safe.selected_skin_id = patch.selected_skin_id;
      if(patch.selected_skill_id !== undefined) safe.selected_skill_id = patch.selected_skill_id;
      const { data, error } = await this.client.from('profiles').update(safe).eq('id', userId).select().single();
      if(error) throw error; return data;
    },
    async recordMatchResult(userId, payload){
      const { data, error } = await this.client.rpc('record_match_result', {
        p_mode: payload.mode || 'FFA',
        p_score: Math.max(0, Math.floor(payload.score||0)),
        p_kills: Math.max(0, Math.floor(payload.kills||0)),
        p_duration_sec: Math.max(0, Math.floor(payload.durationSec||0)),
        p_is_win: !!payload.isWin
      });
      if(error) throw error; return data;
    },
    async purchaseItem(userId, itemType, itemId, price){
      const { data, error } = await this.client.rpc('purchase_item', { p_item_type:itemType, p_item_id:itemId, p_price:Number(price) });
      if(error) throw error; return data;
    },
    async claimDailyReward(userId){
      const { data, error } = await this.client.rpc('claim_daily_reward');
      if(error) throw error; return data;
    },
    async getDailyStatus(userId){
      const { data, error } = await this.client.from('daily_rewards').select('*').eq('user_id', userId).maybeSingle();
      if(error) throw error;
      const today = todayUTC();
      const dr = data || { streak_day:0, last_claim_date:null };
      return { streak_day: dr.streak_day||0, last_claim_date: dr.last_claim_date, can_claim: dr.last_claim_date !== today, today };
    },
    async spinLuckyWheel(userId){
      const { data, error } = await this.client.rpc('spin_lucky_wheel');
      if(error) throw error; return data;
    },
    async getLuckyStatus(userId){
      const { data, error } = await this.client.from('transactions').select('created_at').eq('user_id',userId).eq('kind','lucky_spin').gt('created_at', new Date(Date.now()-24*3600*1000).toISOString()).order('created_at',{ascending:false}).limit(1);
      if(error) throw error;
      const last = data && data[0];
      if(!last) return {can_spin:true, remaining_ms:0};
      const remain = Math.max(0, 24*3600*1000 - (Date.now()-new Date(last.created_at).getTime()));
      return {can_spin: remain===0, remaining_ms:remain, last_spin:last.created_at};
    },
    async listFriends(userId){
      // fetch accepted relations then profiles
      const { data: rels, error } = await this.client.from('friends').select('*').or(`and(requester_id.eq.${userId},status.eq.accepted),and(addressee_id.eq.${userId},status.eq.accepted)`);
      if(error) throw error;
      const ids = [...new Set((rels||[]).map(r=>r.requester_id===userId?r.addressee_id:r.requester_id))];
      if(ids.length===0) return [];
      const { data: profs } = await this.client.from('profiles').select('id,username,player_code,avatar_url,level,last_seen,selected_skin_id').in('id', ids);
      const map = Object.fromEntries((profs||[]).map(p=>[p.id,p]));
      return (rels||[]).map(r=>{
        const otherId = r.requester_id===userId?r.addressee_id:r.requester_id;
        const p = map[otherId] || {};
        const online = p.last_seen ? (Date.now()-new Date(p.last_seen).getTime() < 5*60*1000) : false;
        return { relation_id:r.id, user_id:otherId, username:p.username||'Unknown', player_code:p.player_code||'-', avatar_url:p.avatar_url||'', status: online?'online':'offline', level:p.level||1, selected_skin_id:p.selected_skin_id||'gundala' };
      });
    },
    async listFriendRequests(userId){
      const { data: rels, error } = await this.client.from('friends').select('*').or(`requester_id.eq.${userId},addressee_id.eq.${userId}`).eq('status','pending');
      if(error) throw error;
      const ids = [...new Set((rels||[]).flatMap(r=>[r.requester_id,r.addressee_id]))];
      const { data: profs } = await this.client.from('profiles').select('id,username,player_code').in('id', ids.length?ids:['00000000-0000-0000-0000-000000000000']);
      const map = Object.fromEntries((profs||[]).map(p=>[p.id,p]));
      const incoming = (rels||[]).filter(r=>r.addressee_id===userId).map(r=>({id:r.id, from_user_id:r.requester_id, username:map[r.requester_id]?.username||'Unknown', player_code:map[r.requester_id]?.player_code||'-', created_at:r.created_at}));
      const outgoing = (rels||[]).filter(r=>r.requester_id===userId).map(r=>({id:r.id, to_user_id:r.addressee_id, username:map[r.addressee_id]?.username||'Unknown', player_code:map[r.addressee_id]?.player_code||'-', created_at:r.created_at}));
      return {incoming,outgoing};
    },
    async sendFriendRequest(userId, targetQuery){
      const { data, error } = await this.client.rpc('send_friend_request', { target_username: String(targetQuery||'').trim() });
      if(error) throw error; return data;
    },
    async respondFriendRequest(userId, requestId, accept){
      const status = accept ? 'accepted' : 'rejected';
      const { error } = await this.client.from('friends').update({status}).eq('id', requestId);
      if(error) throw error; return {ok:true};
    },
    async removeFriend(userId, relationId){
      const { error } = await this.client.from('friends').delete().eq('id', relationId);
      if(error) throw error; return {ok:true};
    },
    subscribePresence(userId, username, onChange){
      this.stopPresence();
      state.presence = state.presence || {};
      const channel = this.client.channel('worm_arena_friends');
      state.presenceChannel = channel;
      const read = () => {
        const map = {};
        const s = channel.presenceState();
        Object.values(s).forEach(arr=>arr.forEach(p=>{ if(p.user_id) map[p.user_id]=true; }));
        state.presence = map;
        if(onChange) onChange(map);
      };
      channel.on('presence', {event:'sync'}, read);
      channel.on('presence', {event:'join'}, read);
      channel.on('presence', {event:'leave'}, read);
      channel.subscribe(async status=>{
        if(status==='SUBSCRIBED'){
          await channel.track({user_id:userId, username, online_at:new Date().toISOString()});
          read();
        }
      });
      // heartbeat keeps last_seen fresh for auto-offline fallback
      state.presenceTimer = setInterval(async ()=>{
        try { await this.client.from('profiles').update({last_seen:new Date().toISOString()}).eq('id',userId); } catch(e){}
      }, 60000);
      return channel;
    },
    stopPresence(){
      if(state.presenceTimer){ clearInterval(state.presenceTimer); state.presenceTimer=null; }
      if(state.presenceChannel){ try{ this.client.removeChannel(state.presenceChannel); }catch(e){} state.presenceChannel=null; }
      state.presence={};
    },
    async searchPlayers(userId, query){
      const q = String(query||'').trim(); if(!q) return [];
      const { data, error } = await this.client.from('profiles').select('username,player_code,level,avatar_url').or(`username.ilike.%${q}%,player_code.ilike.%${q}%`).limit(10);
      if(error) throw error; return data||[];
    }
  };
  // ---------- App/state + UI ----------
  const state = {
    mode: 'demo_local',
    adapter: Demo,
    user: null,
    profile: null,
    inventory: [],
    transactions: [],
    progress: [],
    friends: [],
    friendRequests: {incoming:[],outgoing:[]},
    daily: {streak_day:0,last_claim_date:null,can_claim:true},
    lucky: {can_spin:true, remaining_ms:0},
    matchStart: null,
    pendingRoomInvite: null,
    presence: {},
    presenceChannel: null,
    presenceTimer: null,
    shopTab: 'skin',
    uiBound: false
  };

  function isSupabaseConfigured(){
    return !!(CFG && CFG.ENABLE_SUPABASE && CFG.SUPABASE_URL && !CFG.SUPABASE_URL.includes('YOUR_PROJECT') && CFG.SUPABASE_ANON_KEY && !CFG.SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY'));
  }

  function setStatus(msg, kind='info'){
    const el = document.getElementById('waAccountStatus');
    if(!el) return;
    el.textContent = msg;
    el.className = 'text-[11px] mt-1 ' + (kind==='error'?'text-rose-300':kind==='success'?'text-emerald-300':'text-cyan-200/75');
  }

  function toast(msg, type='info'){
    if (window.showToast) window.showToast(msg, type);
    else console.log('[toast]', type, msg);
  }

  function fmtNum(n){ return Number(n||0).toLocaleString('id-ID'); }
  function fmtDate(s){ if(!s) return '-'; const d=new Date(s); if(isNaN(d.getTime())) return s; return d.toLocaleString('id-ID',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}); }

  function currentExpNext(){ return expToNext(state.profile?.level || 1); }
  function expPct(){ const p=state.profile; if(!p) return 0; const next=currentExpNext(); return clamp((p.exp/next)*100,0,100); }

  function ensureProfileDefaults(){
    if(!state.profile) return;
    state.profile.level = Number(state.profile.level||1);
    state.profile.exp = Number(state.profile.exp||0);
    state.profile.coins = Number(state.profile.coins||0);
    state.profile.matches_played = Number(state.profile.matches_played||0);
    state.profile.wins = Number(state.profile.wins||0);
    state.profile.eliminations = Number(state.profile.eliminations||0);
  }

  function renderAccountBar(){
    const bar = document.getElementById('waAccountBar');
    if(!bar) return;
    const logged = !!state.profile;
    const p = state.profile || {};
    const modeLabel = state.mode==='supabase' ? '<span class="text-emerald-300">Supabase Aktif</span>' : '<span class="text-amber-300">Mode Demo Lokal</span>';
    bar.innerHTML = logged ? `
      <div class="flex items-center gap-2 min-w-0">
        <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-violet-500 flex items-center justify-center text-[#050312] font-extrabold text-sm shadow-[0_0_12px_rgba(0,245,255,0.35)] overflow-hidden">
          ${p.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="ava" class="w-full h-full object-cover" onerror="this.style.display='none'">` : esc((p.username||'S').slice(0,1).toUpperCase())}
        </div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-bold text-white text-xs truncate max-w-[120px]">${esc(p.username||'-')}</span>
            <span class="px-1.5 py-0.5 rounded-md bg-[#00f5ff]/15 border border-[#00f5ff]/35 text-[#00f5ff] text-[10px] font-bold">Lv.${fmtNum(p.level||1)}</span>
            <span class="px-1.5 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[10px] font-bold">🪙 ${fmtNum(p.coins||0)}</span>
          </div>
          <div class="text-[10px] text-cyan-200/70 truncate">ID: <span class="font-mono">${esc(p.player_code||'-')}</span> • ${modeLabel}</div>
        </div>
      </div>
      <div class="flex items-center gap-1.5 flex-wrap justify-end">
        <button data-wa-open="profile" class="wa-btn-mini">Profil</button>
        <button data-wa-open="shop" class="wa-btn-mini">Shop</button>
        <button data-wa-open="daily" class="wa-btn-mini">Daily</button>
        <button id="waLogoutBtn" class="wa-btn-mini !border-rose-400/40 !text-rose-200">Logout</button>
      </div>
    ` : `
      <div class="flex items-center gap-2">
        <div class="w-9 h-9 rounded-xl bg-[#150f36] border border-[#00f5ff]/30 flex items-center justify-center text-cyan-200">👤</div>
        <div>
          <div class="font-bold text-white text-xs">Belum login</div>
          <div class="text-[10px] text-cyan-200/70">Simpan progres & koinmu • ${modeLabel}</div>
        </div>
      </div>
      <div class="flex items-center gap-1.5 flex-wrap justify-end">
        <button data-wa-open="auth" class="wa-btn-mini !bg-[#00f5ff]/15 !border-[#00f5ff]/50 !text-[#00f5ff]">Login / Daftar</button>
        <button data-wa-open="shop" class="wa-btn-mini">Shop</button>
        <button data-wa-open="daily" class="wa-btn-mini">Daily</button>
      </div>
    `;
    bindDynamicButtons(bar);
  }

  function bindDynamicButtons(root=document){
    root.querySelectorAll('[data-wa-open]').forEach(btn=>{
      btn.onclick = () => openPanel(btn.getAttribute('data-wa-open'));
    });
    const logout = root.querySelector('#waLogoutBtn');
    if(logout) logout.onclick = handleLogout;
  }

  function openPanel(name){
    const map = { auth:'waAuthModal', profile:'waProfileModal', shop:'waShopModal', inventory:'waInventoryModal', daily:'waDailyModal', lucky:'waLuckyModal', friends:'waFriendsModal' };
    const id = map[name]; if(!id) return;
    if(name !== 'auth' && !state.profile && ['profile','inventory','friends'].includes(name)){
      toast('Silakan login dulu untuk mengakses fitur ini.', 'info');
      openModal('waAuthModal'); return;
    }
    if(name==='profile') renderProfile();
    if(name==='shop') renderShop();
    if(name==='inventory') renderInventory();
    if(name==='daily') { refreshDaily().then(renderDaily); }
    if(name==='lucky') { refreshLucky().then(renderLucky); }
    if(name==='friends') { refreshFriends().then(renderFriends); }
    openModal(id);
  }
  function openModal(id){ const el=document.getElementById(id); if(!el) return; el.classList.remove('hidden'); el.classList.add('flex'); }
  function closeModal(id){ const el=document.getElementById(id); if(!el) return; el.classList.add('hidden'); el.classList.remove('flex'); }
  function closeAllPanels(){ ['waAuthModal','waProfileModal','waShopModal','waInventoryModal','waDailyModal','waLuckyModal','waFriendsModal'].forEach(closeModal); }

  function renderProfile(){
    const p = state.profile; if(!p) return;
    const next = currentExpNext();
    const pct = expPct();
    const set = (id,val)=>{ const el=document.getElementById(id); if(el) el.textContent = val; };
    set('waProfileName', p.username||'-');
    set('waProfileId', p.player_code||'-');
    set('waProfileLevel', fmtNum(p.level||1));
    set('waProfileCoins', fmtNum(p.coins||0));
    set('waProfileMatches', fmtNum(p.matches_played||0));
    set('waProfileWins', fmtNum(p.wins||0));
    set('waProfileKills', fmtNum(p.eliminations||0));
    set('waProfileExpText', `${fmtNum(p.exp||0)} / ${fmtNum(next)} EXP`);
    const bar = document.getElementById('waProfileExpBar'); if(bar) bar.style.width = pct+'%';
    const nameInput = document.getElementById('waEditUsername'); if(nameInput) nameInput.value = p.username||'';
    const ava = document.getElementById('waEditAvatar'); if(ava) ava.value = p.avatar_url||'';
    const avatarPreview = document.getElementById('waProfileAvatar');
    if(avatarPreview){
      avatarPreview.innerHTML = p.avatar_url ? `<img src="${esc(p.avatar_url)}" class="w-full h-full object-cover" onerror="this.remove()">` : esc((p.username||'S').slice(0,1).toUpperCase());
    }
    // history
    const hist = document.getElementById('waMatchHistory');
    if(hist){
      const rows = (state.progress||[]).slice(0,8);
      hist.innerHTML = rows.length ? rows.map(r=>`
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-white/5 text-[11px]">
          <div class="min-w-0">
            <div class="text-white font-semibold truncate">${esc(r.mode||'FFA')} ${r.is_win?'<span class="text-emerald-300">• Menang</span>':'<span class="text-rose-300">• Kalah</span>'}</div>
            <div class="text-cyan-200/60">${fmtDate(r.created_at)}</div>
          </div>
          <div class="text-right shrink-0">
            <div class="text-amber-300 font-bold">+${fmtNum(r.coins_earned||0)} koin</div>
            <div class="text-cyan-200/75">+${fmtNum(r.exp_earned||0)} EXP</div>
          </div>
        </div>`).join('') : '<div class="text-[11px] text-cyan-200/60 py-2">Belum ada riwayat match.</div>';
    }
  }

  function getOwnedSet(){
    const set = new Set();
    (state.inventory||[]).forEach(i=>set.add(i.item_type+':'+i.item_id));
    // base hero skins are always "usable" as character skins in game; shop skins separate
    return set;
  }

  function renderShop(){
    const p = state.profile;
    const coinsEl = document.getElementById('waShopCoins'); if(coinsEl) coinsEl.textContent = fmtNum(p?.coins||0);
    const tabSkin = document.getElementById('waShopTabSkin');
    const tabSkill = document.getElementById('waShopTabSkill');
    if(tabSkin && tabSkill){
      tabSkin.className = 'wa-tab '+(state.shopTab==='skin'?'wa-tab-active':'');
      tabSkill.className = 'wa-tab '+(state.shopTab==='skill'?'wa-tab-active':'');
    }
    const list = document.getElementById('waShopList'); if(!list) return;
    const owned = getOwnedSet();
    const items = SHOP_CATALOG[state.shopTab==='skill'?'skills':'skins'];
    list.innerHTML = items.map(item=>{
      const key = item.type+':'+item.id;
      const isOwned = owned.has(key);
      const canBuy = !!p && !isOwned && !item.rewardOnly && (p.coins||0) >= item.price;
      const equipped = p && ((item.type==='skin' && p.selected_skin_id===item.id) || (item.type==='skill' && p.selected_skill_id===item.id));
      const priceLabel = item.rewardOnly ? '<span class="text-amber-300 font-bold">Reward</span>' : `<span class="text-amber-300 font-bold">🪙 ${fmtNum(item.price)}</span>`;
      const btn = !p ? `<button class="wa-buy-btn" data-wa-open="auth">Login</button>` :
        isOwned ? `<button class="wa-buy-btn ${equipped?'!bg-emerald-500/20 !border-emerald-400/50 !text-emerald-200':''}" data-wa-equip="${item.type}" data-id="${esc(item.id)}">${equipped?'Dipakai':'Pakai'}</button>` :
        item.rewardOnly ? `<button class="wa-buy-btn opacity-60 cursor-not-allowed" disabled>Reward</button>` :
        `<button class="wa-buy-btn ${canBuy?'':'opacity-60 cursor-not-allowed'}" data-wa-buy="${item.type}" data-id="${esc(item.id)}" data-price="${item.price}" ${canBuy?'':'disabled'}>Beli</button>`;
      const visual = item.type==='skin'
        ? `<div class="w-14 h-14 rounded-xl border border-white/15 shadow-inner flex items-center justify-center" style="background:linear-gradient(135deg,${item.color},${item.accent});"><div class="w-7 h-7 rounded-full bg-black/20 border border-white/30"></div></div>`
        : `<div class="w-14 h-14 rounded-xl border border-cyan-300/20 bg-[#0b0822] flex items-center justify-center text-2xl">${item.id==='speed_boost'?'⚡':item.id==='shield'?'🛡️':item.id==='magnet'?'🧲':'✨'}</div>`;
      return `<div class="glass-cyber rounded-2xl p-3 flex gap-3 items-center">
        ${visual}
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2 flex-wrap"><div class="font-bold text-white text-sm">${esc(item.name)}</div>${isOwned?'<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">Dimiliki</span>':''}</div>
          <div class="text-[11px] text-cyan-200/70 leading-snug">${esc(item.desc)}</div>
          <div class="mt-1 flex items-center justify-between gap-2"><div class="text-xs">${priceLabel}</div>${btn}</div>
        </div>
      </div>`;
    }).join('');

    list.querySelectorAll('[data-wa-buy]').forEach(btn=>{
      btn.onclick = async ()=>{
        const type=btn.getAttribute('data-wa-buy'); const id=btn.getAttribute('data-id'); const price=Number(btn.getAttribute('data-price'));
        await handlePurchase(type,id,price);
      };
    });
    list.querySelectorAll('[data-wa-equip]').forEach(btn=>{
      btn.onclick = async ()=>{ await handleEquip(btn.getAttribute('data-wa-equip'), btn.getAttribute('data-id')); };
    });
    bindDynamicButtons(list);
  }

  function renderInventory(){
    const list = document.getElementById('waInventoryList'); if(!list) return;
    if(!state.profile){ list.innerHTML = '<div class="text-sm text-cyan-200/70">Login untuk melihat inventory.</div>'; return; }
    const owned = state.inventory || [];
    if(!owned.length){ list.innerHTML = '<div class="text-sm text-cyan-200/70">Inventory kosong. Beli item di Shop atau dapatkan dari reward.</div>'; return; }
    list.innerHTML = owned.map(it=>{
      const meta = ITEM_BY_ID[it.item_type+':'+it.item_id];
      const name = meta?.name || it.item_id;
      const desc = meta?.desc || (it.item_type==='skin' ? 'Skin kustom.' : 'Item');
      const equipped = (it.item_type==='skin' && state.profile.selected_skin_id===it.item_id) || (it.item_type==='skill' && state.profile.selected_skill_id===it.item_id);
      return `<div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0b0822] border border-[#00f5ff]/15">
        <div class="min-w-0"><div class="text-sm font-bold text-white truncate">${esc(name)} <span class="text-[10px] text-cyan-200/60">(${esc(it.item_type)})</span></div>
        <div class="text-[11px] text-cyan-200/65 truncate">${esc(desc)}</div></div>
        <button class="wa-buy-btn ${equipped?'!bg-emerald-500/20 !border-emerald-400/50 !text-emerald-200':''}" data-wa-equip="${esc(it.item_type)}" data-id="${esc(it.item_id)}">${equipped?'Dipakai':'Pakai'}</button>
      </div>`;
    }).join('');
    list.querySelectorAll('[data-wa-equip]').forEach(btn=>btn.onclick=()=>handleEquip(btn.getAttribute('data-wa-equip'), btn.getAttribute('data-id')));
  }
  function renderDaily(){
    const wrap = document.getElementById('waDailyGrid'); if(!wrap) return;
    const streak = Number(state.daily?.streak_day||0);
    const claimedToday = !state.daily?.can_claim;
    const today = state.daily?.today || todayLocal();
    const last = state.daily?.last_claim_date || null;
    document.getElementById('waDailyStatus').textContent = `Streak: ${streak}/7 • ${state.mode==='supabase'?'Validasi waktu server (UTC date)':'Mode demo lokal (waktu perangkat)'}`;
    document.getElementById('waDailyInfo').textContent = !state.profile
      ? 'Login untuk klaim reward harian.'
      : (claimedToday ? `Reward hari ini sudah diklaim (${last||today}). Datang lagi besok.` : 'Reward hari ini siap diklaim!');
    wrap.innerHTML = DAILY_REWARDS.map(r=>{
      const isClaimed = streak >= r.day && (claimedToday ? true : streak >= r.day); // show claimed up to streak
      const isToday = (claimedToday ? false : (streak % 7) + 1 === r.day);
      const claimed = claimedToday ? r.day <= streak : r.day <= streak;
      return `<div class="rounded-2xl p-3 border ${isToday?'border-amber-300/70 bg-amber-400/10 shadow-[0_0_16px_rgba(251,191,36,0.2)]':'border-[#00f5ff]/20 bg-[#0b0822]/70'} relative overflow-hidden">
        <div class="text-[10px] uppercase tracking-wider ${isToday?'text-amber-300':'text-cyan-200/65'} font-bold">Hari ${r.day}</div>
        <div class="mt-2 text-2xl">${r.skin?'🎁':'🪙'}</div>
        <div class="mt-1 text-xs font-bold text-white leading-snug min-h-[32px]">${esc(r.label)}</div>
        <div class="mt-2 text-[10px] ${claimed?'text-emerald-300':'text-cyan-200/55'} font-semibold">${claimed?'✅ Diklaim':(isToday?'Siap klaim':'Terkunci')}</div>
      </div>`;
    }).join('');
    const btn = document.getElementById('waClaimDailyBtn');
    if(btn){
      btn.disabled = state.profile ? !state.daily?.can_claim : false; // belum login -> klik membuka login
      btn.classList.toggle('opacity-60', btn.disabled);
      btn.textContent = !state.profile ? 'Login untuk klaim' : (state.daily?.can_claim ? 'Klaim Reward Hari Ini' : 'Sudah Diklaim Hari Ini');
    }
  }

  function renderLucky(){
    const status = document.getElementById('waLuckyStatus');
    if(status){
      if(!state.profile) status.textContent = 'Login untuk memutar Lucky Wheel.';
      else if(state.lucky?.can_spin) status.textContent = '1 spin gratis tersedia sekarang!';
      else status.textContent = `Spin gratis berikutnya: ${formatRemaining(state.lucky?.remaining_ms||0)}.`;
    }
    const odds = document.getElementById('waLuckyOdds');
    if(odds){
      const list = (LUCKY_PRIZES); // transparent
      odds.innerHTML = list.map(p=>`<div class="flex items-center justify-between text-[11px] py-0.5 border-b border-white/5"><span class="text-cyan-100/85">${esc(p.label)}</span><span class="text-amber-300 font-bold">${p.pct}%</span></div>`).join('');
    }
    const btn = document.getElementById('waSpinBtn');
    if(btn){
      btn.disabled = state.profile ? !state.lucky?.can_spin : false; // belum login -> klik membuka login
      btn.classList.toggle('opacity-60', btn.disabled);
      btn.textContent = !state.profile ? 'Login untuk klaim' : 'SPIN GRATIS'; // restore label; status bar di atas menjelaskan
    }
  }

  async function renderFriends(){
    const list = document.getElementById('waFriendsList');
    const reqIn = document.getElementById('waFriendRequestsIn');
    const reqOut = document.getElementById('waFriendRequestsOut');
    if(!state.profile){ if(list) list.innerHTML='<div class="text-sm text-cyan-200/70">Login untuk fitur teman.</div>'; return; }
    const friends = state.friends || [];
    list.innerHTML = friends.length ? friends.map(f=>`
      <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0b0822] border border-[#00f5ff]/15">
        <div class="min-w-0">
          <div class="flex items-center gap-2"><span class="w-2 h-2 rounded-full ${((state.presence||{})[f.user_id] || f.status==='online')?'bg-emerald-400':'bg-slate-500'}"></span><span class="font-bold text-white text-sm truncate">${esc(f.username)}</span><span class="text-[10px] text-cyan-200/55 font-mono">${esc(f.player_code)}</span></div>
          <div class="text-[11px] text-cyan-200/65">Lv.${fmtNum(f.level||1)} • ${((state.presence||{})[f.user_id] || f.status==='online')?'Online':'Offline'}</div>
        </div>
        <div class="flex items-center gap-1.5">
          <button class="wa-btn-mini" data-wa-invite-friend="${esc(f.username)}">Undang</button>
          <button class="wa-btn-mini !border-rose-400/40 !text-rose-200" data-wa-remove-friend="${esc(f.relation_id)}">Hapus</button>
        </div>
      </div>`).join('') : '<div class="text-sm text-cyan-200/70">Belum ada teman.</div>';
    const inc = state.friendRequests?.incoming||[]; const out = state.friendRequests?.outgoing||[];
    reqIn.innerHTML = inc.length ? inc.map(r=>`<div class="flex items-center justify-between gap-2 py-1.5 border-b border-white/5 text-[11px]"><div><span class="text-white font-semibold">${esc(r.username)}</span> <span class="text-cyan-200/50 font-mono">${esc(r.player_code)}</span></div><div class="flex gap-1"><button class="wa-btn-mini" data-wa-accept="${esc(r.id)}">Terima</button><button class="wa-btn-mini !border-rose-400/40 !text-rose-200" data-wa-reject="${esc(r.id)}">Tolak</button></div></div>`).join('') : '<div class="text-[11px] text-cyan-200/55">Tidak ada permintaan masuk.</div>';
    reqOut.innerHTML = out.length ? out.map(r=>`<div class="flex items-center justify-between gap-2 py-1.5 border-b border-white/5 text-[11px]"><div><span class="text-white font-semibold">${esc(r.username)}</span> <span class="text-cyan-200/50 font-mono">${esc(r.player_code)}</span></div><span class="text-amber-300">Menunggu</span></div>`).join('') : '<div class="text-[11px] text-cyan-200/55">Tidak ada permintaan keluar.</div>';

    list.querySelectorAll('[data-wa-remove-friend]').forEach(b=>b.onclick=()=>handleRemoveFriend(b.getAttribute('data-wa-remove-friend')));
    list.querySelectorAll('[data-wa-invite-friend]').forEach(b=>b.onclick=()=>handleInviteFriend(b.getAttribute('data-wa-invite-friend')));
    reqIn.querySelectorAll('[data-wa-accept]').forEach(b=>b.onclick=()=>handleRespondFriend(b.getAttribute('data-wa-accept'), true));
    reqIn.querySelectorAll('[data-wa-reject]').forEach(b=>b.onclick=()=>handleRespondFriend(b.getAttribute('data-wa-reject'), false));
  }

  async function refreshAllUserData(){
    if(!state.user || !state.profile) return;
    ensureProfileDefaults();
    try {
      const [profile, inventory, tx, prog] = await Promise.all([
        state.adapter.fetchProfile(state.user.id),
        state.adapter.fetchInventory(state.user.id),
        state.adapter.fetchTransactions(state.user.id),
        state.adapter.fetchProgress(state.user.id)
      ]);
      if(profile) state.profile = { ...state.profile, ...profile };
      state.inventory = inventory || [];
      state.transactions = tx || [];
      state.progress = prog || [];
    } catch(e){ console.warn('refreshAllUserData', e); }
    ensureProfileDefaults();
    renderAccountBar(); renderProfile();
  }

  async function refreshDaily(){ if(!state.profile) return; try { state.daily = await state.adapter.getDailyStatus(state.user.id); } catch(e){ console.warn(e); } }
  async function refreshLucky(){ if(!state.profile) return; try { state.lucky = await state.adapter.getLuckyStatus(state.user.id); } catch(e){ console.warn(e); } }
  async function refreshFriends(){ if(!state.profile) return; try { [state.friends, state.friendRequests] = await Promise.all([state.adapter.listFriends(state.user.id), state.adapter.listFriendRequests(state.user.id)]); } catch(e){ console.warn(e); toast('Gagal memuat teman: '+(e.message||e), 'error'); } }
  // ---------- Actions ----------
  async function handleRegister(e){
    e?.preventDefault();
    const username = document.getElementById('waRegUsername').value.trim();
    const email = document.getElementById('waRegEmail').value.trim();
    const password = document.getElementById('waRegPassword').value;
    const avatar = document.getElementById('waRegAvatar').value.trim();
    const btn = document.getElementById('waRegisterBtn'); btn.disabled=true; btn.textContent='Mendaftar...';
    try{
      const res = await state.adapter.register({username,email,password,avatar_url:avatar});
      if(res.user && !res.profile){ // supabase email confirmation case
        toast('Pendaftaran berhasil. Cek email untuk konfirmasi, lalu login.', 'success');
        setStatus('Cek email untuk konfirmasi akun (Supabase).', 'success');
        return;
      }
      state.user = res.user; state.profile = res.profile;
      ensureProfileDefaults();
      await refreshAllUserData();
      closeModal('waAuthModal');
      toast('Akun berhasil dibuat. Selamat datang, '+state.profile.username+'!', 'success');
      syncNameInputFromProfile();
    } catch(err){ console.error(err); toast(err.message||String(err), 'error'); setStatus(err.message||String(err),'error'); }
    finally{ btn.disabled=false; btn.textContent='Daftar Akun'; }
  }

  async function handleLogin(e){
    e?.preventDefault();
    const email = document.getElementById('waLoginEmail').value.trim();
    const password = document.getElementById('waLoginPassword').value;
    const btn = document.getElementById('waLoginBtn'); btn.disabled=true; btn.textContent='Masuk...';
    try{
      const res = await state.adapter.login({email,password});
      state.user = res.user; state.profile = res.profile;
      ensureProfileDefaults();
      await refreshAllUserData(); await refreshDaily(); await refreshLucky();
      if(state.mode==='supabase' && state.adapter.subscribePresence){
        state.adapter.subscribePresence(state.user.id, state.profile?.username||'Satria', async()=>{
          try{ state.friends = await state.adapter.listFriends(state.user.id); renderFriends(); }catch(e){}
        });
      }
      closeModal('waAuthModal');
      toast('Login berhasil. Halo, '+(state.profile?.username||'Satria')+'!', 'success');
      syncNameInputFromProfile();
    } catch(err){ console.error(err); toast(err.message||String(err), 'error'); setStatus(err.message||String(err),'error'); }
    finally{ btn.disabled=false; btn.textContent='Login'; }
  }

  async function handleLogout(){
    try{ await state.adapter.logout(); } catch(e){ console.warn(e); }
    try{ if(state.mode==='supabase' && state.adapter.stopPresence) state.adapter.stopPresence(); }catch(e){}
    state.user=null; state.profile=null; state.inventory=[]; state.transactions=[]; state.progress=[]; state.friends=[]; state.friendRequests={incoming:[],outgoing:[]};
    renderAccountBar(); closeAllPanels();
    toast('Kamu sudah logout. Data tetap aman tersimpan.', 'info');
  }

  async function handleSaveProfile(){
    if(!state.profile) return;
    const username = document.getElementById('waEditUsername').value.trim();
    const avatar_url = document.getElementById('waEditAvatar').value.trim();
    try{
      const updated = await state.adapter.updateProfile(state.user.id, { username, avatar_url });
      state.profile = { ...state.profile, ...updated };
      renderAccountBar(); renderProfile(); syncNameInputFromProfile();
      toast('Profil disimpan.', 'success');
    } catch(e){ toast(e.message||String(e), 'error'); }
  }

  async function handlePurchase(type,id,price){
    if(!state.profile){ openPanel('auth'); return; }
    const item = ITEM_BY_ID[type+':'+id];
    if(!item) return;
    if(!confirm(`Beli ${item.name} seharga ${item.price} koin?`)) return;
    try{
      await state.adapter.purchaseItem(state.user.id, type, id, price);
      await refreshAllUserData();
      renderShop(); renderInventory();
      toast(`${item.name} berhasil dibeli!`, 'success');
    } catch(e){ toast(e.message||String(e), 'error'); renderShop(); }
  }

  async function handleEquip(type,id){
    if(!state.profile) return;
    try{
      const patch = type==='skin' ? {selected_skin_id:id} : {selected_skill_id:id};
      const updated = await state.adapter.updateProfile(state.user.id, patch);
      state.profile = { ...state.profile, ...updated };
      // apply skill to in-memory local player skill id is read from profile; skin cosmetic handled by name mapping on menu only
      if(type==='skin') applyShopSkinSelectionToMenu(id);
      await refreshAllUserData();
      renderShop(); renderInventory(); renderProfile();
      toast('Item dipakai.', 'success');
    } catch(e){ toast(e.message||String(e), 'error'); }
  }

  function applyShopSkinSelectionToMenu(itemId){
    const inv = (state.inventory||[]).find(i=>i.item_type==='skin' && i.item_id===itemId);
    const baseId = inv?.meta?.baseId || (ITEM_BY_ID['skin:'+itemId]?.meta?.baseId) || itemId;
    const heroIndex = (window.HERO_SKINS||[]).findIndex(s=>s.id===baseId);
    if(heroIndex >= 0 && typeof window.selectHeroSkinByIndex === 'function') window.selectHeroSkinByIndex(heroIndex);
    const badge = document.getElementById('waActiveSkinBadge');
    if(badge){
      const meta = ITEM_BY_ID['skin:'+itemId];
      badge.textContent = meta ? `Skin: ${meta.name}` : (itemId ? `Skin: ${itemId}` : 'Skin: Default');
    }
    if(window.showcaseSnake && window.showcaseSnake.rebuildSkin){
      const base = (window.HERO_SKINS||[])[window.selectedSkinIndex||0] || (window.HERO_SKINS||[])[0];
      window.showcaseSnake.rebuildSkin(getEquippedSkinObject(base));
    }
  }

  async function handleClaimDaily(){
    if(!state.profile){ openPanel('auth'); return; }
    const btn = document.getElementById('waClaimDailyBtn'); btn.disabled=true;
    try{
      const res = await state.adapter.claimDailyReward(state.user.id);
      await refreshAllUserData(); await refreshDaily();
      renderDaily(); renderShop(); renderInventory();
      toast(`Daily Day ${res.day} diklaim: ${res.label}`, 'success');
      burstConfetti();
    } catch(e){
      const msg = e.message||String(e);
      console.error('[claim_daily_reward]', e);
      toast(msg, 'error');
      await refreshDaily(); renderDaily();
      const info=document.getElementById('waDailyInfo'); if(info) info.textContent = 'Gagal klaim: ' + msg;
    }
    finally{ btn.disabled=false; }
  }

  async function handleSpinLucky(){
    if(!state.profile){ openPanel('auth'); return; }
    const btn = document.getElementById('waSpinBtn'); if(btn.disabled) return;
    btn.disabled=true;
    try{
      const result = await state.adapter.spinLuckyWheel(state.user.id); // server decides prize
      await animateLuckyWheel(result);
      await refreshAllUserData(); await refreshLucky();
      renderLucky(); renderShop(); renderInventory();
      toast(`Lucky Wheel: ${result.label}!`, 'success');
    } catch(e){
      const msg = e.message||String(e);
      console.error('[spin_lucky_wheel]', e);
      toast(msg, 'error');
      await refreshLucky(); renderLucky();
      const res=document.getElementById('waLuckyResult'); if(res) res.textContent = 'Gagal spin: ' + msg;
    }
    finally{ btn.disabled=false; }
  }

  function buildLuckyWheel(){
    const canvas = document.getElementById('waLuckyCanvas'); if(!canvas) return;
    const ctx = canvas.getContext('2d'); const size=canvas.width; const r=size/2; ctx.clearRect(0,0,size,size);
    const total = LUCKY_PRIZES.reduce((s,p)=>s+p.pct,0); let start = -Math.PI/2;
    LUCKY_PRIZES.forEach((p,i)=>{
      const ang = (p.pct/total)*Math.PI*2;
      ctx.beginPath(); ctx.moveTo(r,r); ctx.arc(r,r,r-4,start,start+ang); ctx.closePath();
      ctx.fillStyle = i%2? shade(p.color, -20) : p.color; ctx.fill();
      ctx.strokeStyle='rgba(255,255,255,0.35)'; ctx.lineWidth=2; ctx.stroke();
      // label
      ctx.save(); ctx.translate(r,r); ctx.rotate(start+ang/2); ctx.textAlign='right'; ctx.fillStyle='#081018'; ctx.font='bold 12px Inter, sans-serif';
      ctx.fillText(p.label.length>14?p.label.slice(0,13)+'…':p.label, r-16, 4); ctx.restore();
      start += ang;
    });
    // center
    ctx.beginPath(); ctx.arc(r,r,34,0,Math.PI*2); ctx.fillStyle='#0b0822'; ctx.fill(); ctx.strokeStyle='#00f5ff'; ctx.lineWidth=3; ctx.stroke();
    ctx.fillStyle='#00f5ff'; ctx.font='bold 13px Fredoka, sans-serif'; ctx.textAlign='center'; ctx.fillText('SPIN', r, r+4);
  }
  function shade(hex, amt){ try{ const c=hex.replace('#',''); const num=parseInt(c,16); let r=clamp((num>>16)+amt,0,255),g=clamp(((num>>8)&255)+amt,0,255),b=clamp((num&255)+amt,0,255); return '#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join(''); }catch{return hex;} }

  async function animateLuckyWheel(result){
    const canvas = document.getElementById('waLuckyCanvas'); if(!canvas){ return; }
    const prizes = LUCKY_PRIZES; const total = prizes.reduce((s,p)=>s+p.pct,0);
    const index = Math.max(0, prizes.findIndex(p=>p.code===result.prize_code));
    // compute target angle so pointer (top) lands in segment
    let start = -Math.PI/2; let targetMid=0;
    for(let i=0;i<prizes.length;i++){ const ang=(prizes[i].pct/total)*Math.PI*2; if(i===index){ targetMid = start + ang/2; break; } start+=ang; }
    const current = (canvas._rot||0);
    // pointer is at -90deg; we want targetMid + rot to align at -90deg => rot = -90deg - targetMid + k*360
    const pointer = -Math.PI/2;
    let needed = pointer - targetMid;
    // normalize to positive forward rotation
    while(needed < current + Math.PI*4) needed += Math.PI*2;
    const finalRot = needed + (Math.random()*0.12 - 0.06); // small jitter inside slice
    const duration = 3200; const t0 = performance.now();
    await new Promise(resolve=>{
      function frame(now){
        const t = clamp((now-t0)/duration,0,1);
        const ease = 1 - Math.pow(1-t, 3);
        const rot = current + (finalRot-current)*ease;
        canvas.style.transform = `rotate(${rot}rad)`;
        canvas._rot = rot;
        if(t<1) requestAnimationFrame(frame); else { resolve(); }
      }
      requestAnimationFrame(frame);
    });
    document.getElementById('waLuckyResult').textContent = `Hadiah: ${result.label}`;
  }
  async function handleSendFriendRequest(){
    if(!state.profile) return;
    const q = document.getElementById('waFriendQuery').value.trim();
    if(!q) return;
    try{ await state.adapter.sendFriendRequest(state.user.id, q); document.getElementById('waFriendQuery').value=''; toast('Permintaan pertemanan dikirim.', 'success'); await refreshFriends(); renderFriends(); }
    catch(e){ toast(e.message||String(e), 'error'); }
  }
  async function handleRespondFriend(id, accept){
    try{ await state.adapter.respondFriendRequest(state.user.id, id, accept); await refreshFriends(); renderFriends(); toast(accept?'Permintaan diterima.':'Permintaan ditolak.', 'success'); }
    catch(e){ toast(e.message||String(e), 'error'); }
  }
  async function handleRemoveFriend(id){
    if(!confirm('Hapus teman ini?')) return;
    try{ await state.adapter.removeFriend(state.user.id, id); await refreshFriends(); renderFriends(); toast('Teman dihapus.', 'info'); }
    catch(e){ toast(e.message||String(e), 'error'); }
  }
  function handleInviteFriend(username){
    // Integrates with existing room code flow: fill join code if friend gives code? No code known.
    // Practical integration: copy an invite text and prompt user to create room. Also if in lobby, copy room code.
    const code = (window.onlineState && window.onlineState.roomCode) ? window.onlineState.roomCode : null;
    if(code){
      const text = `Ayo mabar Worm Arena Nusantara! Room code: ${code}`;
      copyText(text);
      toast(`Undangan untuk ${username} disalin. Kirim kode room: ${code}`, 'success');
    } else {
      copyText(`Ayo main Worm Arena Nusantara! Buat room Online lalu kirim kode ke ${username}.`);
      toast(`Buat room online dulu, lalu klik Undang lagi untuk menyalin kode room ke ${username}.`, 'info');
      openPanel('friends');
    }
  }
  async function copyText(t){ try{ await navigator.clipboard.writeText(t);}catch{ const ta=document.createElement('textarea'); ta.value=t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } }

  function syncNameInputFromProfile(){
    if(!state.profile) return;
    const inp = document.getElementById('playerNameInput');
    if(inp && (!inp.value || inp.value === 'Satria')) inp.value = state.profile.username;
  }

  // ---------- Game hooks ----------
  function onMatchStart(){
    state.matchStart = { t: Date.now(), mode: window.selectedMode || 'FFA' };
  }
  async function onMatchEnd(result){
    // result: {score,kills,mode,isWin,reason}
    if(!state.profile || !state.user) return;
    const started = state.matchStart?.t || Date.now();
    const durationSec = Math.max(0, Math.floor((Date.now()-started)/1000));
    const payload = {
      mode: result?.mode || window.selectedMode || 'FFA',
      score: Math.max(0, Math.floor(result?.score||0)),
      kills: Math.max(0, Math.floor(result?.kills||0)),
      durationSec,
      isWin: !!result?.isWin
    };
    try{
      const res = await state.adapter.recordMatchResult(state.user.id, payload);
      await refreshAllUserData();
      const msg = `+${fmtNum(res.exp_gained||0)} EXP • +${fmtNum(res.coins_gained||0)} koin${res.levels_gained?` • Naik ${res.levels_gained} level!`:''}`;
      toast(msg, 'success');
      showMatchRewardBanner(res);
    } catch(e){ console.warn('recordMatchResult failed', e); toast('Gagal menyimpan progres match: '+(e.message||e), 'error'); }
  }

  function showMatchRewardBanner(res){
    const el = document.getElementById('waMatchRewardBanner');
    if(!el) return;
    el.innerHTML = `<div class="font-bold text-[#00f5ff]">Reward Match</div>
      <div class="text-white text-sm">+${fmtNum(res.exp_gained||0)} EXP • +${fmtNum(res.coins_gained||0)} Koin</div>
      <div class="text-[11px] text-cyan-200/75">Level ${fmtNum(res.level||1)} • ${fmtNum(res.exp||0)}/${fmtNum(res.next_exp||100)} EXP</div>`;
    el.classList.remove('hidden');
  }

  function getSelectedSkillId(){ return state.profile?.selected_skill_id || null; }
  function getSelectedShopSkinId(){ return state.profile?.selected_skin_id || null; }

  // Returns a local-only skin override for the equipped shop/custom skin.
  // Keeps base id so BroadcastChannel room payloads (skinId) keep working.
  function getEquippedSkinObject(baseSkin){
    const base = baseSkin || (window.HERO_SKINS||[])[0];
    const id = getSelectedShopSkinId();
    if(!id) return base;
    const inv = (state.inventory||[]).find(i=>i.item_type==='skin' && i.item_id===id);
    const meta = inv?.meta || ITEM_BY_ID['skin:'+id]?.meta || null;
    if(!meta && (ITEM_BY_ID['skin:'+id]?.id)){
      return { ...base, name: ITEM_BY_ID['skin:'+id].name, desc: ITEM_BY_ID['skin:'+id].desc,
        colors: [ITEM_BY_ID['skin:'+id].color||base.colors[0], ITEM_BY_ID['skin:'+id].accent||base.colors[1], base.colors[2]||base.colors[0]],
        emissive: ITEM_BY_ID['skin:'+id].color||base.emissive };
    }
    if(!meta) return base;
    if(meta.baseId && base && base.id !== meta.baseId) return base; // preview/head mismatch guard
    const colors = (meta.colors && meta.colors.length>=2) ? [meta.colors[0], meta.colors[1], meta.colors[2]||base.colors[2]||meta.colors[0]] : base.colors;
    return { ...base, name: meta.name || ('Custom '+base.name), desc: meta.desc || base.desc,
      colors, emissive: colors[0], accent: colors[1],
      pattern: meta.pattern||'solid', accessory: meta.accessory||'none' };
  }

  // ---------- Random skin editor ----------
  const customSkinState = { baseId: 'gundala', color:'#00f5ff', accent:'#fbbf24', pattern:'solid', accessory:'none', name:'Skin Kustom' };

  function rand(arr){ return arr[Math.floor(Math.random()*arr.length)]; }
  function randomColor(){ return '#'+Math.floor(Math.random()*0xFFFFFF).toString(16).padStart(6,'0'); }
  function applyCustomSkinToPreview(){
    const base = (window.HERO_SKINS||[]).find(s=>s.id===customSkinState.baseId) || (window.HERO_SKINS||[])[0];
    if(!base) return;
    const skin = {
      ...base,
      id: 'custom_preview',
      name: 'Custom ' + base.name,
      colors: [customSkinState.color, customSkinState.accent, base.colors[2] || customSkinState.accent],
      desc: `Kustom (${customSkinState.pattern}${customSkinState.accessory!=='none'?', '+customSkinState.accessory:''})`
    };
    if(window.showcaseSnake && window.showcaseSnake.rebuildSkin) window.showcaseSnake.rebuildSkin(skin);
    const badge = document.getElementById('waActiveSkinBadge');
    if(badge) badge.textContent = `Skin: Custom ${base.name}`;
    // store as pending custom for save
    state._pendingCustomSkin = skin;
  }
  function randomizeSkin(){
    const bases = (window.HERO_SKINS||[]).map(s=>s.id);
    customSkinState.baseId = rand(bases.length?bases:['gundala']);
    customSkinState.color = randomColor();
    customSkinState.accent = randomColor();
    customSkinState.pattern = rand(['solid','stripe','neon']);
    customSkinState.accessory = rand(['none','crown','ring']);
    applyCustomSkinToPreview();
    toast('Skin acak diterapkan ke preview. Klik Simpan untuk menyimpan.', 'info');
  }
  function resetCustomSkin(){
    state._pendingCustomSkin = null;
    const base = (window.HERO_SKINS||[])[(window.selectedSkinIndex||0)] || (window.HERO_SKINS||[])[0];
    if(base && window.showcaseSnake) window.showcaseSnake.rebuildSkin(base);
    const badge = document.getElementById('waActiveSkinBadge'); if(badge) badge.textContent = 'Skin: Default';
    toast('Preview skin direset.', 'info');
  }
  async function saveCustomSkin(){
    if(!state.profile){ openPanel('auth'); return; }
    const skin = state._pendingCustomSkin;
    if(!skin){ toast('Randomize dulu sebelum menyimpan.', 'info'); return; }
    const id = 'custom_' + Math.random().toString(36).slice(2,8);
    const meta = { name: 'Custom Skin', baseId: customSkinState.baseId, colors:[customSkinState.color,customSkinState.accent,skin.colors[2]], pattern:customSkinState.pattern, accessory:customSkinState.accessory, desc:skin.desc };
    try{
      if(state.mode==='demo_local'){
        const db = loadDemoDB();
        if(!db.inventory.find(i=>i.user_id===state.user.id && i.item_type==='skin' && i.item_id===id)){
          db.inventory.push({id:Date.now()+Math.random(), user_id:state.user.id, item_type:'skin', item_id:id, acquired_via:'editor', meta, created_at:nowISO()});
          db.transactions.push({id:Date.now()+Math.random(), user_id:state.user.id, kind:'reward', item_type:'skin', item_id:id, coins_delta:0, exp_delta:0, meta:{source:'skin_editor'}, created_at:nowISO()});
          saveDemoDB(db);
        }
      } else {
        // supabase: store as inventory item (allowed by RLS insert own). No coin cost.
        const { error } = await state.adapter.client.from('inventory').insert({ user_id: state.user.id, item_type:'skin', item_id:id, acquired_via:'editor', meta });
        if(error) throw error;
      }
      // also register as a local shop-like item for rendering
      ITEM_BY_ID['skin:'+id] = { id, type:'skin', name: meta.name + ' ('+customSkinState.baseId+')', desc: meta.desc, price:0, color:meta.colors[0], accent:meta.colors[1], meta };
      await refreshAllUserData();
      // equip it
      await handleEquip('skin', id);
      toast('Skin kustom disimpan ke inventory!', 'success');
    } catch(e){ console.error(e); toast('Gagal menyimpan skin: '+(e.message||e), 'error'); }
  }

  function burstConfetti(){
    // lightweight confetti using DOM
    const root = document.body;
    for(let i=0;i<24;i++){
      const s=document.createElement('div');
      s.style.cssText=`position:fixed;top:20%;left:${50+(Math.random()*40-20)}%;width:8px;height:14px;border-radius:2px;background:hsl(${Math.random()*360},90%,60%);z-index:9999;pointer-events:none;`;
      root.appendChild(s);
      const dx=(Math.random()*2-1)*220, dy=300+Math.random()*300, rot=(Math.random()*720-360);
      s.animate([{transform:'translate(0,0) rotate(0deg)',opacity:1},{transform:`translate(${dx}px,${dy}px) rotate(${rot}deg)`,opacity:0}],{duration:1200+Math.random()*600,easing:'cubic-bezier(.2,.8,.2,1)'}).onfinish=()=>s.remove();
    }
  }
  function wireUI(){
    if(state.uiBound) return; state.uiBound = true;
    document.querySelectorAll('[data-wa-close]').forEach(b=> b.addEventListener('click', ()=> closeModal(b.getAttribute('data-wa-close'))));
    bindDynamicButtons(document);
    const reg = document.getElementById('waRegisterForm'); if(reg) reg.addEventListener('submit', handleRegister);
    const log = document.getElementById('waLoginForm'); if(log) log.addEventListener('submit', handleLogin);
    document.getElementById('waSaveProfileBtn')?.addEventListener('click', handleSaveProfile);
    document.getElementById('waShopTabSkin')?.addEventListener('click', ()=>{state.shopTab='skin'; renderShop();});
    document.getElementById('waShopTabSkill')?.addEventListener('click', ()=>{state.shopTab='skill'; renderShop();});
    document.getElementById('waClaimDailyBtn')?.addEventListener('click', handleClaimDaily);
    document.getElementById('waSpinBtn')?.addEventListener('click', handleSpinLucky);
    document.getElementById('waSendFriendBtn')?.addEventListener('click', handleSendFriendRequest);
    document.getElementById('waFriendQuery')?.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); handleSendFriendRequest(); }});
    document.getElementById('waRandomSkinBtn')?.addEventListener('click', randomizeSkin);
    document.getElementById('waSaveCustomSkinBtn')?.addEventListener('click', saveCustomSkin);
    document.getElementById('waResetCustomSkinBtn')?.addEventListener('click', resetCustomSkin);
    document.getElementById('waCopyPlayerIdBtn')?.addEventListener('click', ()=>{ if(state.profile){ copyText(state.profile.player_code); toast('ID pemain disalin.', 'success'); } });
    // quick nav buttons in HUD/menu
    document.getElementById('waOpenShopFromMenu')?.addEventListener('click', ()=>openPanel('shop'));
    document.getElementById('waOpenDailyFromMenu')?.addEventListener('click', ()=>openPanel('daily'));
    document.getElementById('waOpenLuckyFromMenu')?.addEventListener('click', ()=>openPanel('lucky'));
    document.getElementById('waOpenFriendsFromMenu')?.addEventListener('click', ()=>openPanel('friends'));
    document.getElementById('waOpenInventoryFromMenu')?.addEventListener('click', ()=>openPanel('inventory'));
    // close on backdrop click
    ['waAuthModal','waProfileModal','waShopModal','waInventoryModal','waDailyModal','waLuckyModal','waFriendsModal'].forEach(id=>{
      const el=document.getElementById(id); if(!el) return;
      el.addEventListener('click', (e)=>{ if(e.target===el) closeModal(id); });
    });
  }

  async function init(){
    wireUI();
    buildLuckyWheel();
    const configured = isSupabaseConfigured();
    if(configured){
      try {
        await Supa.init();
        state.adapter = Supa; state.mode='supabase';
        setStatus('Supabase aktif. Login untuk sinkronisasi permanen.', 'success');
      } catch(e){
        console.warn('Supabase init failed, fallback to demo', e);
        state.adapter = Demo; state.mode='demo_local';
        setStatus('Supabase gagal dimuat/konfigurasi salah. Mode demo lokal aktif.', 'error');
        toast('Supabase belum aktif benar. Menggunakan Mode Demo Lokal.', 'info');
      }
    } else {
      state.adapter = Demo; state.mode='demo_local';
      setStatus('Mode Demo Lokal: data tersimpan di browser ini saja.', 'info');
    }
    // restore session
    try {
      const sess = await state.adapter.getSessionUser();
      if(sess && sess.user){
        state.user = sess.user; state.profile = sess.profile;
        if(!state.profile && state.adapter.fetchProfile){ state.profile = await state.adapter.fetchProfile(state.user.id); }
        await refreshAllUserData(); await refreshDaily(); await refreshLucky();
        syncNameInputFromProfile();
        if(state.profile?.selected_skin_id) applyShopSkinSelectionToMenu(state.profile.selected_skin_id);
        if(state.mode==='supabase' && state.adapter.subscribePresence){
          state.adapter.subscribePresence(state.user.id, state.profile?.username||'Satria', async()=>{
            try{ state.friends = await state.adapter.listFriends(state.user.id); renderFriends(); }catch(e){}
          });
        }
        if(state.profile?.selected_skill_id) {/* skill is passive; applied in reward calc */}
      }
    } catch(e){ console.warn('session restore failed', e); }
    renderAccountBar();
    renderDaily(); renderLucky();
    // periodic lucky countdown refresh
    setInterval(()=>{ if(document.getElementById('waLuckyModal') && !document.getElementById('waLuckyModal').classList.contains('hidden')) { if(state.profile && !state.lucky.can_spin && state.lucky.remaining_ms>0){ state.lucky.remaining_ms = Math.max(0,state.lucky.remaining_ms-1000); if(state.lucky.remaining_ms===0) state.lucky.can_spin=true; renderLucky(); } } },1000);
    console.log('[WASystems] ready', state.mode);
  }

  // expose API for game hooks
  window.WASystems = {
    init, onMatchStart, onMatchEnd, getState:()=>state, getSelectedSkillId, getSelectedShopSkinId,
    openPanel, refreshAllUserData, getEquippedSkinObject,
    // Dipakai oleh engine multiplayer online. Hanya mengembalikan client ANON.
    getSupabaseClient: () => (state.mode === 'supabase' && Supa.client) ? Supa.client : null,
    isSupabaseReady: () => state.mode === 'supabase' && !!Supa.client,
    // helper for game: apply start-of-match perks (balanced)
    applyMatchStartPerks(player){
      if(!player) return;
      const skill = getSelectedSkillId();
      if(skill==='shield' && (window.selectedMode==='FFA' || window.selectedMode==='1V1' || window.selectedMode==='2V2')){ player.hasMbgShield = true; }
      if(skill==='magnet'){ player.magnetTimer = Math.max(player.magnetTimer||0, 8); }
      if(skill==='speed_boost'){ player._skillBoostEff = true; } // used to slightly reduce boost mass drain
      if(skill==='double_exp'){ player._skillDoubleExp = true; }
    }
  };

  // auto init after DOM ready. `ready` dipakai game sebelum membuka room online.
  window.WASystems.ready = (document.readyState === 'loading')
    ? new Promise(resolve => document.addEventListener('DOMContentLoaded', () => init().then(resolve, resolve)))
    : init();
})();
