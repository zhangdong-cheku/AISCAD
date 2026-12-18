import { useEffect, type RefObject } from 'react';

export function useDialogFocus(ref: RefObject<HTMLElement>) {
  useEffect(() => {
    const host=ref.current;
    if (!host) return;
    const previous=document.activeElement as HTMLElement | null;
    const selector='button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]';
    (host.querySelector<HTMLElement>(selector) ?? host).focus();
    const onKey=(event:KeyboardEvent) => {
      if(event.key!=='Tab') return;
      const elements=[...host.querySelectorAll<HTMLElement>(selector)].filter(el=>el.getClientRects().length>0);
      const first=elements[0],last=elements[elements.length-1];
      if(!first) {event.preventDefault();host.focus();return;}
      if(event.shiftKey && (document.activeElement===first || !host.contains(document.activeElement))) {event.preventDefault();last.focus();}
      else if(!event.shiftKey && (document.activeElement===last || !host.contains(document.activeElement))) {event.preventDefault();first.focus();}
    };
    host.addEventListener('keydown',onKey);
    return ()=>{host.removeEventListener('keydown',onKey); if(previous?.isConnected) previous.focus();};
  },[ref]);
}
