export type DesignerMessage={id:string;role:'user'|'assistant';text:string};
export type DesignerChange={path:string;kind:'add'|'update'|'delete';before?:string;after?:string;bytes:number};
export type DesignerSnapshot={
  messages:DesignerMessage[];activity:string[];changes:DesignerChange[];
  busy:boolean;error:string;setup:string;changeToken:string;status:string;available:boolean;development:boolean;
};
