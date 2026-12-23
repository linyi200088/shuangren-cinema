const socket = io();
const $ = id => document.getElementById(id);
let room = new URLSearchParams(location.search).get("room") || "";
let peers = new Map();
let localStream = null;
let ignoreSync = false;
const pcs = new Map();
const video = $("video");

function setStatus(s){ $("connection").textContent = s; }
function makeRoom(){
  room = Math.random().toString(36).slice(2,8).toUpperCase();
  history.replaceState({}, "", `?room=${room}`);
  joinRoom();
}
function joinRoom(){
  if(!room) return;
  socket.emit("join-room", room);
  $("roomCode").textContent = room;
  $("copyInvite").disabled = false;
  $("voiceOn").disabled = false;
}
$("createRoom").onclick = makeRoom;
$("copyInvite").onclick = async () => {
  const url = `${location.origin}/?room=${room}`;
  try { await navigator.clipboard.writeText(url); $("copyInvite").textContent = "已复制！"; }
  catch { prompt("复制这个邀请链接：", url); }
};
$("loadMovie").onclick = () => {
  const url = $("movieUrl").value.trim();
  if(!/^https?:\/\//i.test(url)) return alert("请输入完整的 http:// 或 https:// 地址");
  $("movieFrame").src = url;
  $("embedHint").textContent = "正在尝试加载。若持续空白，说明网站可能禁止嵌入。";
};
$("loadVideo").onclick = () => {
  const url = $("videoUrl").value.trim();
  if(!/^https?:\/\//i.test(url)) return alert("请粘贴可直接访问的视频文件链接");
  video.src = url; video.load();
};
function emitSync(type){
  if(ignoreSync || !room) return;
  socket.emit("sync", {type, time: video.currentTime || 0});
}
video.addEventListener("play", () => emitSync("play"));
video.addEventListener("pause", () => emitSync("pause"));
video.addEventListener("seeked", () => emitSync("seek"));
socket.on("sync", async msg => {
  if(!video.src) return;
  ignoreSync = true;
  try {
    if(msg.type === "seek" || Math.abs(video.currentTime - msg.time) > 1.2) video.currentTime = msg.time;
    if(msg.type === "play" && video.paused) await video.play();
    if(msg.type === "pause" && !video.paused) video.pause();
  } catch(e) {}
  setTimeout(() => ignoreSync = false, 350);
});
socket.on("connect", () => { setStatus("已连接"); if(room) joinRoom(); });
socket.on("disconnect", () => setStatus("连接中断"));
socket.on("room-joined", data => {
  const all = [...data.peers];
  $("members").textContent = `${Math.min(all.length + 1,2)} / 2 人`;
  all.forEach(id => createPeer(id, true));
});
socket.on("peer-joined", data => { $("members").textContent = "2 / 2 人"; });
socket.on("peer-left", () => { $("members").textContent = "1 / 2 人"; $("voiceStatus").textContent = "对方已离开语音房间"; });
socket.on("webrtc-signal", async ({from, signal}) => {
  const pc = pcs.get(from) || createPeer(from, false);
  try {
    if(signal.type === "offer"){
      await pc.setRemoteDescription(signal);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit("webrtc-signal", {to: from, signal: pc.localDescription});
    } else if(signal.type === "answer"){
      await pc.setRemoteDescription(signal);
    } else if(signal.candidate){
      await pc.addIceCandidate(signal);
    }
  } catch(e){ console.warn(e); }
});
function createPeer(id, initiator){
  if(pcs.has(id)) return pcs.get(id);
  const pc = new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
  pcs.set(id, pc);
  if(localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  pc.onicecandidate = e => { if(e.candidate) socket.emit("webrtc-signal",{to:id,signal:e.candidate}); };
  pc.ontrack = e => { $("remoteAudio").srcObject = e.streams[0]; $("voiceStatus").textContent = "语音已连接"; };
  if(initiator){
    pc.onnegotiationneeded = async () => {
      try { await pc.setLocalDescription(await pc.createOffer()); socket.emit("webrtc-signal",{to:id,signal:pc.localDescription}); } catch(e){}
    };
  }
  return pc;
}
$("voiceOn").onclick = async () => {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    for(const [id,pc] of pcs) localStream.getTracks().forEach(t => pc.addTrack(t,localStream));
    $("voiceStatus").textContent = "麦克风已开启，等待对方加入…";
    $("voiceOff").disabled = false;
    // Re-negotiate after adding microphone tracks.
    for(const [id,pc] of pcs){
      try { await pc.setLocalDescription(await pc.createOffer()); socket.emit("webrtc-signal",{to:id,signal:pc.localDescription}); } catch(e){}
    }
  } catch(e){ alert("无法开启麦克风。请使用 HTTPS 部署，并允许浏览器访问麦克风。"); }
};
$("voiceOff").onclick = () => {
  if(localStream) localStream.getTracks().forEach(t=>t.stop());
  localStream = null; $("voiceStatus").textContent = "语音已关闭"; $("voiceOff").disabled = true;
};
if(room) joinRoom();
