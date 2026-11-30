declare module 'virtual:rama-fontpicker' {
  import type {ComponentType} from 'react';
  const FontPicker:ComponentType<{defaultValue?:string;autoLoad?:boolean;value?:(family:string)=>void;inputId?:string}>|null;
  export default FontPicker;
}
