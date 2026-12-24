import test from 'node:test';
import assert from 'node:assert/strict';
import {minimumPasswordLength,passwordHint,passwordIssue,passwordTooLong} from '../supabase/functions/_shared/password-policy.mjs';
import {readJsonBody} from '../supabase/functions/_shared/request-body.mjs';
import {createLoginHandler} from '../supabase/functions/solar-login/handler.mjs';
import {userDetailsRequest} from '../app/user-admin-details.mjs';

test('credential policy supports Arabic phrases and respects the provider byte limit without truncation',()=>{
 assert.equal(minimumPasswordLength,12);
 for(const input of ['ألواح بيضاء ٢٠٢٦','كلمة المرور لمدينة هادئة','a-long-fixture-phrase','ت'.repeat(30)+'-fixture-123']){
  assert.equal(passwordIssue(input),'');
 }
 assert.equal(passwordIssue('أ'.repeat(31)+'-fixture-12'),passwordTooLong);
 assert.equal(passwordIssue('a'.repeat(65)+'🌞🌞'),passwordTooLong);
 assert.equal(passwordIssue('Hello-1234🌞'),passwordHint);
 for(const weak of [null,'','       test       ','qwerty123456','١٢٣٤٥٦٧٨٩٠١٢٣٤٥','رمزرمزرمزرمز','كلمة المرور١٢٣٤','a'.repeat(72)])
  assert.ok(passwordIssue(weak));
});
test('account details validate new or intentionally reset credentials only',()=>{
 const user={username:'new_user',display_name:'حساب تجريبي',honorific:'',phone:'07701234567',password:'123456789012'};
 const target={id:'old',token:'live'};
 assert.throws(()=>userDetailsRequest(user,null),/سهلة/);
 assert.throws(()=>userDetailsRequest(user,target,true),/سهلة/);
 assert.equal(Object.hasOwn(userDetailsRequest(user,target),'password'),false);
 const password=' عبارة طويلة للاختبار 12 ';
 assert.equal(userDetailsRequest({...user,password},null).password,password);
});
test('bounded JSON reader validates bytes, stream length, encoding and object shape',async()=>{
 const body=new TextEncoder().encode(JSON.stringify({name:'البطارية'}));
 const request=(bytes,headers)=>new Request('https://fixture.invalid',{method:'POST',body:bytes,headers});
 assert.deepEqual(await readJsonBody(request(body),body.length),{name:'البطارية'});
 await assert.rejects(readJsonBody(request(body),body.length-1),/body_limit/);
 await assert.rejects(readJsonBody(request('{}',{'Content-Length':'9000'})),/body_limit/);
 for(const bytes of ['[]','false','null','}{',Uint8Array.from([0xff])])await assert.rejects(readJsonBody(request(bytes)));
 const stream=new ReadableStream({start(controller){
  controller.enqueue(body.subarray(0,10));controller.enqueue(body.subarray(10));controller.close();
 }});
 const streamed=new Request('https://fixture.invalid',{method:'POST',body:stream,duplex:'half'});
 await assert.rejects(readJsonBody(streamed,body.length-1),/body_limit/);
});
test('an oversized sign-in form fails before any Auth operation and is never cached',async()=>{
 let calls=0;
 const unexpected=()=>{calls++;throw Error('Unexpected provider request');};
 const login=createLoginHandler({makeAdmin:unexpected,makeAuth:unexpected});
 const response=await login(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({login:'fixture',password:'x'.repeat(9000)})}));
 assert.equal(response.status,400);assert.equal(calls,0);
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal((await response.json()).code,'invalid_request');
});
