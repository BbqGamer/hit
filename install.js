export function setupInstall(){
  const button=document.getElementById('install');
  const dialog=document.getElementById('installHelp');
  const steps=document.getElementById('installSteps');
  const note=document.getElementById('installNote');
  const warning=document.getElementById('installWarning');
  const ua=navigator.userAgent;
  const apple=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
  const android=/Android/.test(ua);
  const secure=window.isSecureContext===true;
  const display=window.matchMedia?.('(display-mode: standalone), (display-mode: fullscreen)');
  let promptEvent=null,installed=false;

  function update(){
    button.hidden=installed||navigator.standalone===true||!!display?.matches||location.protocol==='file:';
    button.querySelector('span').textContent=apple?'Dodaj do ekranu głównego':
      secure?'Zainstaluj aplikację':'Jak zainstalować aplikację?';
    if(button.hidden&&dialog.open)dialog.close();
  }

  function help(){
    warning.hidden=secure;
    if(!secure)warning.textContent='Na tym adresie HTTP możesz korzystać z aplikacji przez Wi-Fi. Skaner na żywo i tryb offline wymagają HTTPS. Opcja dodania skrótu zależy od przeglądarki.';
    document.getElementById('installTitle').textContent=apple?'Dodaj do ekranu głównego':'Instalacja aplikacji';
    let instructions;
    if(apple){
      instructions=['Otwórz adres bezpośrednio w Safari. W menu strony stuknij „Udostępnij”.',
        'Wybierz „Dodaj do ekranu głównego”. Jeśli tej opcji nie ma, przewiń na sam dół i stuknij „Edytuj czynności”. Tam dodaj ją do listy.',
        'Jeśli widzisz opcję otwierania jako aplikacji, włącz ją. Stuknij „Dodaj”.'];
      note.textContent='Jeśli oglądasz stronę w innej aplikacji, skopiuj ten adres do Safari.';
      const address=document.createElement('code');
      address.textContent=location.origin+location.pathname;
      note.append(address);
    }else if(android){
      instructions=['Otwórz aplikację w Chrome i rozwiń menu ⋮.',
        'Wybierz „Dodaj do ekranu głównego” i potwierdź instalację lub utworzenie skrótu.'];
      note.textContent='Jeśli przeglądarka proponuje tylko skrót, sprawdź, czy adres zaczyna się od https://.';
    }else{
      instructions=['W Chrome lub Edge otwórz menu przeglądarki i wybierz opcję instalacji strony jako aplikacji.',
        'Na Macu w Safari wybierz „Plik”, a potem „Dodaj do Docka”.'];
      note.textContent=secure?'Jeśli nie widzisz instalacji, sprawdź, czy gra jest już na liście aplikacji.':'Na laptopie uruchom grę pod adresem http://127.0.0.1:3000/.';
    }
    steps.replaceChildren(...instructions.map(text=>{
      const li=document.createElement('li');li.textContent=text;return li;
    }));
    if(apple)steps.firstChild.append(' ',button.querySelector('svg').cloneNode(true));
    dialog.showModal();
  }
  window.addEventListener('beforeinstallprompt',event=>{
    if(!secure||apple||location.protocol==='file:')return;
    event.preventDefault();promptEvent=event;update();
  });
  window.addEventListener('appinstalled',()=>{installed=true;promptEvent=null;update()});
  display?.addEventListener?.('change',update);
  button.onclick=async()=>{
    if(!secure||apple)return help();
    const event=promptEvent;
    promptEvent=null;
    try{
      if(event){
        await event.prompt();
        if((await event.userChoice)?.outcome==='accepted'){installed=true;update()}
      }else if(typeof navigator.install==='function'){
        await navigator.install();
        installed=true;update();
      }else help();
    }catch(error){if(error.name!=='AbortError')help()}
  };
  update();
}
