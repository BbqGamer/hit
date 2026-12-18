import QrScanner from './vendor/qr-scanner.min.js';

// Only open() requests permission. A visibility change can reuse a live stream,
// but must never trigger getUserMedia or a second permission prompt.
export function createCamera(video,onCode,onUnavailable){
  const canvas=document.createElement('canvas');
  let session=null;
  function stop(stream){
    stream?.getTracks().forEach(track=>track.stop());
  }
  function suspend(){
    if(!session)return;
    session.round++;
    clearTimeout(session.timer);
    session.running=false;
    if(session.track){
      session.track.enabled=false;
      video.pause();
    }
  }
  function close(){
    if(!session)return;
    suspend();
    const old=session;session=null;
    if(old.track)old.track.onended=null;
    stop(old.stream);
    video.srcObject=null;
    old.engine?.terminate?.();
  }
  function unavailable(s,message){
    if(session!==s)return;
    close();
    onUnavailable(message);
  }
  function interrupted(s){
    unavailable(s,'Aparat został zatrzymany. Stuknij „Wznów aparat” lub wpisz numer karty.');
  }
  function resume(){
    const s=session;
    if(!s?.track||document.hidden||s.running)return;
    if(s.track.readyState==='ended'||!s.stream.active)return interrupted(s);
    s.running=true;
    const round=++s.round;
    const visible=()=>session===s&&round===s.round&&!document.hidden;
    s.track.enabled=true;
    if(video.srcObject!==s.stream)video.srcObject=s.stream;
    let lastFrame=performance.now();
    const scan=async()=>{
      if(!visible())return;
      if(s.track.readyState==='ended'||!s.stream.active)return interrupted(s);
      const width=video.videoWidth,height=video.videoHeight;
      if(video.paused||video.readyState<2||!width||!height||s.track.muted){
        if(performance.now()-lastFrame>4000)return interrupted(s);
      }else{
        lastFrame=performance.now();
        if(!document.querySelector('dialog[open]')){
          const size=Math.round(Math.min(width,height)*.8);
          const scanRegion={x:Math.floor((width-size)/2),y:Math.floor((height-size)/2),
            width:size,height:size,downScaledWidth:400,downScaledHeight:400};
          let result;
          try{
            result=await QrScanner.scanImage(video,{canvas,scanRegion,qrEngine:s.engine,returnDetailedScanResult:true});
            s.errors=0;
          }catch(err){
            if(!visible())return;
            if(String(err).includes(QrScanner.NO_QR_CODE_FOUND))s.errors=0;
            else if(++s.errors>=5)return unavailable(s,'Nie udało się odczytać obrazu. Wznów aparat lub wpisz numer karty.');
          }
          if(result&&visible()&&!document.querySelector('dialog[open]'))onCode(result.data);
        }
      }
      if(visible())s.timer=setTimeout(scan,100);
    };
    video.play().catch(()=>{if(visible())interrupted(s)});
    s.timer=setTimeout(scan,100);
  }
  async function open(){
    if(session||document.hidden)return;
    const s=session={round:0,errors:0,running:false};
    if(window.isSecureContext===false||!navigator.mediaDevices?.getUserMedia){
      return unavailable(s,'Brak dostępu do aparatu. Otwórz grę przez HTTPS lub wpisz numer karty.');
    }
    try{
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if(session!==s)return stop(stream);
      s.stream=stream;
      const track=stream.getVideoTracks()[0];
      if(!track||track.readyState==='ended')return interrupted(s);
      track.onended=()=>interrupted(s);
      track.enabled=!document.hidden;
      const engine=await QrScanner.createQrEngine();
      if(session!==s){engine.terminate?.();return}
      s.track=track;s.engine=engine;
      resume();
    }catch(err){
      unavailable(s,err.name==='NotAllowedError'?'Brak zgody na dostęp do aparatu. Możesz wpisać numer karty.':
        'Nie udało się uruchomić aparatu. Spróbuj ponownie lub wpisz numer karty.');
    }
  }
  return {open,resume,suspend,close};
}
