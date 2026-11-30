import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { parameters } from '../shared/parameters';

export function AutomationButtons({ disabled, automatedIds, onOpen }: { disabled: boolean; automatedIds: readonly string[]; onOpen(id: string): void }) {
  const [targets,setTargets]=useState<{id:string;name:string;label:HTMLLabelElement;nameHost:HTMLElement}[]>([]);
  const automated=new Set(automatedIds);
  useEffect(()=>{
    const labels=parameters.flatMap(parameter=>{
      const input=document.getElementById(parameter.id),label=input?.closest('label');
      if(!input||!label)return [];
      input.setAttribute('aria-label',parameter.name);
      label.classList.add('automatable-parameter');
      let nameHost=label.querySelector<HTMLElement>('.parameter-name');
      if(!nameHost){
        nameHost=document.createElement('span');nameHost.className='parameter-name';
        nameHost.textContent=parameter.name;
        for(const node of [...label.childNodes])if(node.nodeType===Node.TEXT_NODE)node.remove();
        label.insertBefore(nameHost,label.firstChild);
      }
      return [{id:parameter.id,name:parameter.name,label,nameHost}];
    });
    setTargets(labels);
    return ()=>{for(const {label} of labels)label.classList.remove('automatable-parameter');};
  },[]);
  return <>{targets.flatMap(({id,name,label,nameHost})=>[
    createPortal(<button type="button" className="automate-button" data-timeline-view aria-label={`Automate ${name}`} disabled={disabled}
      onClick={event=>{event.preventDefault();event.stopPropagation();onOpen(id);}}>Automate</button>,label,id),
    automated.has(id)&&nameHost&&createPortal(<span className="automated-indicator" role="img" aria-label={`${name}: Automated`} title="Automated"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 9 6 3 10 6"/><circle cx="2" cy="9" r="1.5"/><circle cx="6" cy="3" r="1.5"/><circle cx="10" cy="6" r="1.5"/></svg></span>,nameHost,`${id}-automated`),
  ])}</>;
}
