import {useEffect,useState} from 'react';
import type {Engine} from 'virtual:rama-engine';
import {formatTimelineTime} from '../shared/timeline';

export function CutButton({engine,timelineHost,disabled,onCut}:{engine:Engine|null;timelineHost:HTMLElement|null;disabled:boolean;onCut():void}){
  const [time,setTime]=useState('0:00');
  useEffect(()=>{
    const sync=()=>{
      const clock=engine?.timelineState();
      if(clock?.exporting)return;
      const seconds=clock?.time??0;
      setTime(formatTimelineTime(Number.isFinite(seconds)?Math.max(0,seconds):0,60));
    };
    sync();timelineHost?.addEventListener('rama-time',sync);
    return()=>timelineHost?.removeEventListener('rama-time',sync);
  },[engine,timelineHost]);
  return <button className="scene-cut-button" disabled={disabled} title="Switch to the selected scene at the current playhead" onClick={onCut}>Cut {time}</button>;
}
