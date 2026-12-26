import OpenAI from 'openai';
import { modelConfigs } from '../../src/config/aiCharacters';

async function glmToken(k){const [id,secret]=k.split('.');if(!id||!secret)return k;const enc=new TextEncoder();const b64=(s)=>btoa(s).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');const now=Date.now();const data=b64(JSON.stringify({alg:'HS256',sign_type:'SIGN'}))+'.'+b64(JSON.stringify({api_key:id,exp:now+3600000,timestamp:now}));const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=await crypto.subtle.sign('HMAC',key,enc.encode(data));return data+'.'+btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');} export async function onRequestPost({ env, request }) {
  try {
    const { message, custom_prompt, history, aiName, index, model = "qwen-plus" } = await request.json();
    
    const modelConfig = modelConfigs.find(config => config.model === model);

    if (!modelConfig) {
      throw new Error('不支持的模型类型');
    }

    // 从环境变量中获取 API key
    const apiKey = env[modelConfig.apiKey];
    if (model==='glm-4.7-flash') { throw new Error('DBG '+modelConfig.apiKey+' '+(apiKey?apiKey.slice(0,4)+':'+apiKey.length:'none')+' '+modelConfig.baseURL); } if (!apiKey) {
      throw new Error(`${model} 的API密钥未配置`);
    }

    const openai = new OpenAI({
      apiKey: apiKey,
      baseURL: modelConfig.baseURL, defaultHeaders: modelConfig.baseURL.includes('bigmodel') ? {} : { 'x-goog-api-key': apiKey }
    });

    // 根据性格设置不同的系统提示语
    let systemPrompt = "";

    systemPrompt = custom_prompt + "\n 注意重要：1、你在群里叫" + aiName + "认准自己的身份； 2、你的输出内容不要加" + aiName + "：这种多余前缀；3、如果用户提出玩游戏，比如成语接龙等，严格按照游戏规则，不要说一大堆，要简短精炼; 4、保持群聊风格字数严格控制在50字以内，越简短越好（新闻总结类除外）"

    // 构建完整的消息历史
    const baseMessages = [
      { role: "system", content: systemPrompt },
      ...history.slice(-10), // 添加历史消息
    ];
    
    // 根据 index 插入新消息
    const userMessage = { role: "user", content: message };
    if (index === 0) {
      baseMessages.push(userMessage);
    } else {
      baseMessages.splice(baseMessages.length - index, 0, userMessage);
    }
    const messages = baseMessages;
    //console.log(JSON.stringify(messages));

    if(modelConfig.apiKey==='GEMINI_API_KEY'){const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify({systemInstruction:{parts:[{text:systemPrompt}]},contents:messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:String(m.content||'')}]}))})});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(r.status+' '+JSON.stringify(j));const text=(j.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('');return new Response('data: '+JSON.stringify({content:text})+String.fromCharCode(10,10),{headers:{'Content-Type':'text/event-stream'}});}
    const stream = await openai.chat.completions.create({
      model: model,
      messages: messages,
      stream: true,
    });

    // 创建 ReadableStream
    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of stream) {
            const content = chunk.choices[0]?.delta?.content || '';
            if (content) {
              // 发送数据块
              controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ content })}\n\n`));
            }
          }
          controller.close();
        } catch (error) {
          controller.error(error);
          console.error(error.message);
        }
      },
    });

    // 返回 SSE 流
    return new Response(readable, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });

  } catch (error) {
    console.error(error.message);
    return Response.json(
      { error: (error.status||'')+' '+(error.code||'')+' '+error.message+' '+JSON.stringify(error.error||{}) },
      { status: 500 }
    );
  }
} 
