// Isolated portable client harness only. Join a bot table using the regular game protocol.
(async () => {
  async function start(){
  const res = await fetch('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:'测试玩家',targetPlayers:2})});
  const {room,token,error} = await res.json();
  if(!room) throw Error(error);
  const socket = new WebSocket('ws://127.0.0.1:3000/ws');
  const send = msg => socket.send(JSON.stringify(msg));
  return new Promise((resolve,reject)=>{
  socket.onopen = () => send({type:'hello',roomId:room.id,token});
  const actions = [{type:'add-bot'},{type:'ready',ready:true},{type:'start'}];
  socket.onmessage = ({data}) => {
    const m = JSON.parse(data);
    if(m.type==='error'){socket.close();reject(Error(m.message));return;}
    if(m.type!=='state') return;
    if(m.room.game){
      socket.close();
      localStorage.setItem('nomad:seat:'+room.id,token);
      sessionStorage.testRoom=room.id;
      resolve();
      return;
    }
    const action = actions[m.room.revision];
    if(action)send({...action,requestId:crypto.randomUUID(),revision:m.room.revision});
  };
  });
  }
  for(let i=0;i<3;i++)await start();
  location.reload();
})().catch(e=>window.testResult=String(e));
