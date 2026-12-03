import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {DesignerService} from './service.js';
export function registerDesigner(app:FastifyInstance,service:DesignerService){
  app.get('/api/designer',()=>service.snapshot());
  app.post('/api/designer/messages',{bodyLimit:64000},async(request,reply)=>{
    const {message,browserId}=z.object({message:z.string().trim().min(1).max(16000),browserId:z.string().uuid().optional()}).strict().parse(request.body);
    service.send(message,browserId);return reply.code(202).send({accepted:true});
  });
  app.post('/api/designer/stop',()=>{service.stop();return {stopping:true};});
  app.post('/api/designer/reset',async()=>{await service.reset();return {reset:true};});
  app.post('/api/designer/apply',async request=>{
    const {changeToken}=z.object({changeToken:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(request.body);
    return service.apply(changeToken);
  });
  app.addHook('onClose',async()=>{await service.close();});
}
