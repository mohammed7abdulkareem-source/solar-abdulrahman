import {pushWorkspaceLocation,workspaceURL} from './workspace-history.mjs';

const requestIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validRequestId=value=>typeof value==='string'&&requestIdPattern.test(value)?value:'';

export function profitNotificationTarget(notice){
 if(notice?.event==='profit_transfer_requested'||notice?.event==='profit_transfer_decided'){
  return {tab:'transfers',requestId:validRequestId(notice.profit_transfer_request_id)};
 }
 if(notice?.event?.startsWith('profit_'))return {tab:'settlements',requestId:''};
 return null;
}

export function readProfitLocation(search){
 const params=new URLSearchParams(search),tab=params.get('profitTab');
 if(params.get('section')!=='profit'||!['transfers','settlements'].includes(tab))return {tab:undefined,requestId:''};
 return {tab,requestId:tab==='transfers'?validRequestId(params.get('profitRequest')):''};
}

export function profitNoticeURL(target,href){
 const url=new URL(workspaceURL('profit',href),href);
 url.searchParams.set('profitTab',target.tab);
 if(target.tab==='transfers'&&validRequestId(target.requestId))url.searchParams.set('profitRequest',target.requestId);
 return url;
}

export function openProfitNoticeLocation(target,userId,alreadyOnProfit){
 const url=profitNoticeURL(target,window.location.href);
 if(url.href===window.location.href)return;
 if(alreadyOnProfit)pushWorkspaceLocation(url,userId);
 else{
  // Normal section navigation already added a history entry.
  window.history.replaceState(window.history.state,'',url);
  window.dispatchEvent(new Event('solar-workspace-location'));
 }
}

export function subscribeProfitLocation(notify){
 window.addEventListener('solar-workspace-location',notify);
 window.addEventListener('popstate',notify);
 return ()=>{
  window.removeEventListener('solar-workspace-location',notify);
  window.removeEventListener('popstate',notify);
 };
}
export const currentLocationSearch=()=>window.location.search;
export const serverLocationSearch=()=>'';
