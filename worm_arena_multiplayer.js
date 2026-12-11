/**
 * Worm Arena Nusantara - Supabase Realtime multiplayer engine
 * ------------------------------------------------------------------
 * Komunikasi antiar-device (browser A <-> browser B lewat internet)
 * menggunakan Supabase Realtime Broadcast + Presence.
 *
 * TIDAK ada localStorage / BroadcastChannel untuk sinkronisasi antar pemain.
 * localStorage hanya dipakai (opsional) oleh sistem akun di worm_arena_systems.js.
 *
 * Frontend hanya memakai ANON KEY. Service Role Key TIDAK PERNAH dipakai di sini.
 *
 * Event yang dipancarkan ke game (onEvent):
 *   {type:'connection', status:'connecting'|'online'|'offline', message}
 *   {type:'players', players:[...]}          -> daftar lobby & remote
 *   {type:'player_state', player:{...}}      -> posisi/arah/skor/boost/eliminasi
 *   {type:'room_status', status:'LOBBY'|'COUNTDOWN'|'PLAYING'}
 *   {type:'host_changed', hostUid}
 *   {type:'error', message}
 */
(function (global) {
  'use strict';

  var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var HEARTBEAT_MS = 20000;
  var SUBSCRIBE_TIMEOUT_MS = 12000;

  function generateRoomCode() {
    var out = '';
    for (var i = 0; i < 5; i++) out += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    return out;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function OnlineArena(opts) {
    opts = opts || {};
    this.supabase = opts.supabase || null;
    this.restUrl = opts.restUrl || '';                 // https://xxx.supabase.co/rest/v1
    this.anonKey = opts.anonKey || '';                 // ANON KEY (aman di frontend)
    this.playerId = opts.playerId || ('p_' + Math.random().toString(36).slice(2, 10));
    this.name = opts.name || 'Pahlawan';
    this.skinId = opts.skinId || 'gundala';
    this.team = opts.team || null;
    this.mode = opts.mode || 'FFA';
    this.onEvent = opts.onEvent || function () {};

    this.roomCode = null;
    this.room = null;
    this.isHost = false;
    this.channel = null;
    this.connStatus = 'offline';
    this.playersMap = new Map();
    this._heartbeatTimer = null;
    this._cleanupTimer = null;
    this._reconnecting = false;
    this._leaving = false;
  }

  OnlineArena.prototype._emit = function (type, data) {
    var ev = Object.assign({ type: type }, data || {});
    try { this.onEvent(ev); } catch (e) { console.warn('[OnlineArena] onEvent error', e); }
  };

  OnlineArena.prototype.getPlayers = function () {
    var arr = Array.from(this.playersMap.values()).map(function (p) {
      return Object.assign({}, p, { uid: p.pid });
    });
    arr.sort(function (a, b) { return (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0); });
    return arr;
  };

  OnlineArena.prototype._upsertLocalSelf = function () {
    var cur = this.playersMap.get(this.playerId) || {};
    this.playersMap.set(this.playerId, Object.assign({}, cur, {
      pid: this.playerId,
      uid: this.playerId,
      name: this.name,
      skinId: this.skinId,
      team: this.team,
      isHost: this.isHost,
      online: true
    }));
  };

  /** Hybrid membership: Presence ( realtime ) + tabel room_players (validasi backend ). */
  OnlineArena.prototype._syncPresence = function () {
    var states = {};
    try { states = (this.channel && this.channel.presenceState) ? this.channel.presenceState() : {}; } catch (e) {}
    var online = new Set();
    Object.keys(states).forEach(function (key) {
      (states[key] || []).forEach(function (s) { if (s && s.pid) online.add(s.pid); });
    });

    // Jika presence sudah aktif, anggap yang tidak punya presence sudah keluar.
    if (online.size > 0) {
      var self = this;
      Array.from(this.playersMap.keys()).forEach(function (pid) {
        if (pid !== self.playerId && !online.has(pid)) self.playersMap.delete(pid);
      });
      Object.keys(states).forEach(function (pid) {
        var metas = states[pid] || [];
        var m = metas[metas.length - 1] || {};
        var cur = self.playersMap.get(pid) || {};
        self.playersMap.set(pid, Object.assign({}, cur, {
          pid: pid,
          uid: pid,
          name: m.name || cur.name || 'Pahlawan',
          skinId: m.skinId || cur.skinId || 'gundala',
          team: (m.team !== undefined ? m.team : cur.team) || null,
          isHost: !!(m.isHost || cur.isHost),
          online: true
        }));
      });
    }
    this._upsertLocalSelf();
    this._emit('players', { players: this.getPlayers() });
  };

  OnlineArena.prototype._refreshPlayersFromDb = async function () {
    if (!this.roomCode) return;
    var res = await this.supabase
      .from('room_players')
      .select('uid,name,skin_id,team,is_host,last_seen')
      .eq('room_code', this.roomCode);
    if (res.error) { console.warn('[OnlineArena] refreshPlayers', res.error); return; }
    var self = this;
    (res.data || []).forEach(function (r) {
      if (r.uid === self.playerId) return;
      var cur = self.playersMap.get(r.uid) || {};
      self.playersMap.set(r.uid, Object.assign({}, cur, {
        pid: r.uid, uid: r.uid, name: r.name || cur.name || 'Pahlawan',
        skinId: r.skin_id || cur.skinId || 'gundala',
        team: r.team || null, isHost: !!r.is_host
      }));
    });
    this._upsertLocalSelf();
    this._emit('players', { players: this.getPlayers() });
  };

  OnlineArena.prototype._onPlayerState = function (payload) {
    if (!payload || !payload.pid || payload.pid === this.playerId) return;
    var cur = this.playersMap.get(payload.pid) || {};
    var next = Object.assign({}, cur, payload, { pid: payload.pid, uid: payload.pid, online: true });
    // kolom DB memakai snake_case, payload realtime memakai camelCase -> samakan
    if (payload.skin_id && !payload.skinId) next.skinId = payload.skin_id;
    this.playersMap.set(payload.pid, next);
    this._emit('player_state', { player: next });
  };

  OnlineArena.prototype._applyRoomStatus = function (status) {
    if (!status) return;
    if (this.room) this.room.status = status;
    this._emit('room_status', { status: status, mode: this.room && this.room.mode });
  };

  OnlineArena.prototype._onDbChange = function (payload) {
    if (!payload) return;
    var rec = payload.new || payload.old || {};
    var pid = rec.uid;
    if (!pid) return;

    if (payload.eventType === 'DELETE') {
      if (pid === this.playerId && this._leaving) return;
      this.playersMap.delete(pid);
      this._emit('players', { players: this.getPlayers() });
      return;
    }

    if (pid === this.playerId) {
      this.isHost = !!rec.is_host;
      this._upsertLocalSelf();
    } else {
      var cur = this.playersMap.get(pid) || {};
      this.playersMap.set(pid, Object.assign({}, cur, {
        pid: pid, uid: pid, name: rec.name || cur.name || 'Pahlawan',
        skinId: rec.skin_id || cur.skinId || 'gundala',
        team: rec.team || null, isHost: !!rec.is_host
      }));
    }
    if (rec.is_host) {
      this._emit('host_changed', { hostUid: pid });
      if (this.room) this.room.hostUid = pid;
    }
    this._emit('players', { players: this.getPlayers() });
  };

  OnlineArena.prototype._startHeartbeat = function () {
    var self = this;
    this._stopHeartbeat();
    this._heartbeatTimer = setInterval(function () {
      if (!self.roomCode || self._leaving) return;
      self.supabase.from('room_players')
        .update({ last_seen: new Date().toISOString() })
        .eq('room_code', self.roomCode)
        .eq('uid', self.playerId)
        .then(function (r) { if (r.error) console.warn('[OnlineArena] heartbeat', r.error); });
      if (self.isHost) {
        self.supabase.rpc('cleanup_stale_rooms')
          .then(function (r) { if (r.error) console.warn('[OnlineArena] cleanup', r.error); });
      }
      // Safety net: kalau event presence/postgres_changes terlewat, sinkron ulang dari DB
      self._refreshPlayersFromDb().catch(function (e) { console.warn('[OnlineArena] resync', e); });
    }, HEARTBEAT_MS);
  };

  OnlineArena.prototype._stopHeartbeat = function () {
    if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
  };

  /** Buat/pasang channel Realtime. Hanya resolve setelah SUBSCRIBED + presence aktif. */
  OnlineArena.prototype._subscribe = async function (code) {
    var self = this;
    if (this.channel) {
      try { await this.supabase.removeChannel(this.channel); } catch (e) {}
      this.channel = null;
    }

    var ch = this.supabase.channel('worm_room_' + code, {
      config: { presence: { key: this.playerId }, broadcast: { self: false } }
    });
    this.channel = ch;

    ch.on('presence', { event: 'sync' }, function () { self._syncPresence(); });
    ch.on('presence', { event: 'join' }, function () { self._syncPresence(); });
    ch.on('presence', { event: 'leave' }, function () { self._syncPresence(); });
    ch.on('broadcast', { event: 'player_state' }, function (m) { self._onPlayerState(m.payload); });
    ch.on('broadcast', { event: 'player_hello' }, function (m) {
      if (m.payload && m.payload.pid) self._onPlayerState(m.payload);
    });
    ch.on('broadcast', { event: 'room_status' }, function (m) {
      if (m.payload && m.payload.status) self._applyRoomStatus(m.payload.status);
    });
    ch.on('postgres_changes', {
      event: '*', schema: 'public', table: 'room_players', filter: 'room_code=eq.' + code
    }, function (m) { self._onDbChange(m); });
    ch.on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'code=eq.' + code
    }, function (m) {
      if (m.new && m.new.status) {
        if (self.room) self.room.hostUid = m.new.host_uid || self.room.hostUid;
        self._applyRoomStatus(m.new.status);
      }
    });

    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) {
          settled = true;
          self.connStatus = 'offline';
          self._emit('connection', { status: 'offline', message: 'Timeout menghubungkan ke Supabase Realtime.' });
          reject(new Error('Timeout menghubungkan ke server realtime (12 detik). Periksa koneksi internet / Realtime di Supabase.'));
        }
      }, SUBSCRIBE_TIMEOUT_MS);

      ch.subscribe(async function (status) {
        if (status === 'SUBSCRIBING') {
          if (!settled) self._emit('connection', { status: 'connecting', message: 'Menghubungkan ke server room...' });
          return;
        }
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          self.connStatus = 'online';
          try { await ch.track({
            pid: self.playerId, name: self.name, skinId: self.skinId,
            team: self.team, isHost: self.isHost, joinedAt: Date.now()
          }); } catch (e) { console.warn('[OnlineArena] track', e); }
          self._emit('connection', { status: 'online', message: 'Terhubung ke Supabase Realtime' });
          self._syncPresence();
          self._startHeartbeat();
          if (!settled) { settled = true; resolve(true); }
          return;
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          self.connStatus = 'offline';
          self._emit('connection', { status: 'offline', message: 'Koneksi realtime terputus (' + status + ').' });
          if (!settled && status !== 'CLOSED') {
            clearTimeout(timer);
            settled = true;
            reject(new Error('Gagal membuka kanal Realtime (' + status + '). Aktifkan Realtime untuk tabel rooms & room_players.'));
          } else if (settled && !self._leaving) {
            self._reconnect();
          }
        }
      });
    });
  };

  OnlineArena.prototype._reconnect = async function () {
    var self = this;
    if (!this.roomCode || this._reconnecting || this._leaving) return;
    this._reconnecting = true;
    for (var i = 1; i <= 3; i++) {
      if (this._leaving || !this.roomCode) break;
      try {
        this._emit('connection', { status: 'connecting', message: 'Mencoba menyambung ulang (' + i + '/3)...' });
        await this._subscribe(this.roomCode);
        await this._refreshPlayersFromDb();
        this._emit('connection', { status: 'online', message: 'Koneksi dipulihkan.' });
        break;
      } catch (e) {
        console.warn('[OnlineArena] reconnect', e);
        await sleep(900 * i);
      }
    }
    this._reconnecting = false;
  };

  /** BUAT ROOM: hanya sukses setelah Supabase mengonfirmasi insert + subscribe. */
  OnlineArena.prototype.createRoom = async function () {
    if (!this.supabase) throw new Error('Supabase belum dikonfigurasi.');
    this._leaving = false;
    var room = null, code = null, err = null;
    for (var attempt = 0; attempt < 8; attempt++) {
      var candidate = generateRoomCode();
      var res = await this.supabase.from('rooms').insert({
        code: candidate,
        host_uid: this.playerId,
        mode: this.mode,
        status: 'LOBBY'
      }).select().single();
      if (!res.error && res.data) { room = res.data; code = candidate; break; }
      if (res.error && (res.error.code === '23505' || (res.error.message || '').toLowerCase().indexOf('duplicate') >= 0)) continue;
      err = res.error;
      break;
    }
    if (!room) throw new Error(err ? ('Gagal membuat room di server: ' + err.message) : 'Gagal membuat kode room unik. Coba lagi.');

    this.roomCode = code;
    this.room = room;
    this.isHost = true;
    this._upsertLocalSelf();

    var ins = await this.supabase.from('room_players').upsert({
      room_code: code, uid: this.playerId, name: this.name,
      skin_id: this.skinId, team: this.team, is_host: true,
      last_seen: new Date().toISOString()
    }, { onConflict: 'room_code,uid' });
    if (ins.error) {
      await this.supabase.from('rooms').delete().eq('code', code).eq('host_uid', this.playerId);
      throw new Error('Gagal mendaftarkan host ke room: ' + ins.error.message);
    }

    try {
      await this._subscribe(code);
    } catch (e) {
      // rollback: jangan pernah menganggap room berhasil tanpa backend
      await this.supabase.from('room_players').delete().eq('room_code', code).eq('uid', this.playerId);
      await this.supabase.from('rooms').delete().eq('code', code).eq('host_uid', this.playerId);
      this.roomCode = null; this.room = null; this.isHost = false;
      throw e;
    }
    await this._announce();
    this._applyRoomStatus(room.status || 'LOBBY');
    return { ok: true, code: code, room: room };
  };

  /** GABUNG ROOM: validasi kode & kapasitas lewat backend sebelum masuk. */
  OnlineArena.prototype.joinRoom = async function (rawCode) {
    if (!this.supabase) throw new Error('Supabase belum dikonfigurasi.');
    var code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z2-9]{5}$/.test(code)) throw new Error('Kode room harus 5 karakter (huruf/angka, tanpa I/O/0/1).');

    var q = await this.supabase.from('rooms').select('*').eq('code', code).maybeSingle();
    if (q.error) throw new Error('Gagal memvalidasi room: ' + q.error.message);
    if (!q.data) throw new Error('Room "' + code + '" tidak ditemukan. Periksa kode dari Host.');
    var room = q.data;

    var expired = room.expires_at && new Date(room.expires_at).getTime() < Date.now();
    if (expired) throw new Error('Room "' + code + '" sudah kedaluwarsa. Minta Host membuat room baru.');
    if (room.status === 'PLAYING') throw new Error('Pertandingan di room "' + code + '" sudah berlangsung.');

    var cnt = await this.supabase.from('room_players').select('uid', { count: 'exact', head: true }).eq('room_code', code);
    if (cnt.error) throw new Error('Gagal mengecek kapasitas room: ' + cnt.error.message);
    var maxPlayers = room.max_players || 8;
    if ((cnt.count || 0) >= maxPlayers) throw new Error('Room "' + code + '" sudah penuh (' + maxPlayers + ' pemain).');

    this.roomCode = code;
    this.room = room;
    this.isHost = false;
    this._leaving = false;

    var ins = await this.supabase.from('room_players').upsert({
      room_code: code, uid: this.playerId, name: this.name,
      skin_id: this.skinId, team: this.team, is_host: false,
      last_seen: new Date().toISOString()
    }, { onConflict: 'room_code,uid' });
    if (ins.error) throw new Error('Gagal bergabung ke room: ' + ins.error.message);

    try {
      await this._subscribe(code);
      await this._refreshPlayersFromDb();
    } catch (e) {
      await this.supabase.from('room_players').delete().eq('room_code', code).eq('uid', this.playerId);
      this.roomCode = null; this.room = null;
      throw e;
    }
    await this._announce();
    // Sinkronkan status terakhir room (bisa saja Host sudah menekan MULAI sebelum Guest join)
    this._applyRoomStatus(room.status || 'LOBBY');
    return { ok: true, code: code, room: room };
  };

  /** Beritahu pemain lain bahwa saya baru masuk room (lobby langsung terisi). */
  OnlineArena.prototype._announce = async function () {
    if (!this.channel) return;
    try {
      await this.channel.send({ type: 'broadcast', event: 'player_hello', payload: {
        pid: this.playerId, name: this.name, skinId: this.skinId,
        team: this.team, isHost: this.isHost, online: true
      } });
    } catch (e) { console.warn('[OnlineArena] announce', e); }
  };

  /** Kirim state pemain (posisi, arah, kecepatan, skin, skor, boost, eliminasi). */
  OnlineArena.prototype.sendPlayerState = async function (state) {
    if (!this.channel || !this.roomCode || this._leaving) return false;
    var payload = Object.assign({ pid: this.playerId, name: this.name, skinId: this.skinId, team: this.team }, state || {});
    var cur = this.playersMap.get(this.playerId) || {};
    this.playersMap.set(this.playerId, Object.assign({}, cur, payload));
    try {
      var res = await this.channel.send({ type: 'broadcast', event: 'player_state', payload: payload });
      if (res && res !== 'ok') {
        var msg = typeof res === 'string' ? res : ((res.error && res.error.message) || 'error');
        this._emit('connection', { status: 'offline', message: 'Gagal mengirim state: ' + msg });
        return false;
      }
      return true;
    } catch (e) {
      console.warn('[OnlineArena] sendPlayerState', e);
      return false;
    }
  };

  /** Host mengubah status room di DB lalu broadcast (semua klien menerima). */
  OnlineArena.prototype.setRoomStatus = async function (status) {
    if (!this.roomCode) throw new Error('Kamu tidak sedang berada di room.');
    if (!this.isHost) throw new Error('Hanya Host yang bisa mengatur pertandingan.');
    if (['LOBBY', 'COUNTDOWN', 'PLAYING', 'FINISHED'].indexOf(status) < 0) throw new Error('Status room tidak valid.');
    var res = await this.supabase.from('rooms')
      .update({ status: status, updated_at: new Date().toISOString() })
      .eq('code', this.roomCode)
      .eq('host_uid', this.playerId);
    if (res.error) throw new Error('Gagal mengubah status room: ' + res.error.message);
    if (this.room) this.room.status = status;
    if (this.channel) {
      try { await this.channel.send({ type: 'broadcast', event: 'room_status', payload: { status: status } }); } catch (e) {}
    }
    this._applyRoomStatus(status);
    return true;
  };

  OnlineArena.prototype.setTeam = async function (team) {
    this.team = team;
    this._upsertLocalSelf();
    if (this.channel) {
      try {
        await this.channel.track({
          pid: this.playerId, name: this.name, skinId: this.skinId,
          team: this.team, isHost: this.isHost, joinedAt: Date.now()
        });
      } catch (e) {}
      this._syncPresence();
    }
    if (this.roomCode) {
      await this.supabase.from('room_players').update({ team: team })
        .eq('room_code', this.roomCode).eq('uid', this.playerId);
    }
    this._emit('players', { players: this.getPlayers() });
  };

  OnlineArena.prototype.updateProfile = function (patch) {
    if (patch.name !== undefined) this.name = patch.name;
    if (patch.skinId !== undefined) this.skinId = patch.skinId;
    if (patch.team !== undefined) this.team = patch.team;
    this._upsertLocalSelf();
    this._emit('players', { players: this.getPlayers() });
  };

  OnlineArena.prototype.leaveRoom = async function () {
    this._leaving = true;
    this._stopHeartbeat();
    var code = this.roomCode;
    var wasHost = this.isHost;
    if (code && this.supabase) {
      // hapus keanggotaan di backend -> semua klien auto-update lewat postgres_changes + presence
      await this.supabase.from('room_players').delete().eq('room_code', code).eq('uid', this.playerId);
      if (wasHost) {
        try { await this.supabase.rpc('promote_room_host', { p_code: code }); } catch (e) { console.warn('[OnlineArena] promote', e); }
      }
    }
    if (this.channel) {
      try { await this.channel.untrack(); } catch (e) {}
      try { await this.supabase.removeChannel(this.channel); } catch (e) {}
      this.channel = null;
    }
    this.roomCode = null;
    this.room = null;
    this.isHost = false;
    this.connStatus = 'offline';
    this.playersMap.clear();
    this._emit('connection', { status: 'offline', message: 'Keluar dari room.' });
  };

  /** Dipanggil saat tab ditutup: DELETE keepalive (tidak menunggu response). */
  OnlineArena.prototype.leaveRoomBeacon = function () {
    if (!this.roomCode || !this.restUrl || !this.anonKey || typeof fetch !== 'function') return;
    var url = this.restUrl + '/room_players?room_code=eq.' + encodeURIComponent(this.roomCode) +
      '&uid=eq.' + encodeURIComponent(this.playerId);
    try {
      fetch(url, {
        method: 'DELETE',
        keepalive: true,
        headers: { 'apikey': this.anonKey, 'authorization': 'Bearer ' + this.anonKey }
      }).catch(function () {});
    } catch (e) {}
  };

  global.WormArenaOnline = {
    OnlineArena: OnlineArena,
    generateRoomCode: generateRoomCode
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.WormArenaOnline;
