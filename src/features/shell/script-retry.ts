/**
 * 画面を動かすプログラム（JS）を取りそこねたら、間をあけて取り直すスクリプト。プログラムより先に動くよう、<head> にそのまま書く。
 * Safari は、先読み（preload）に失敗したプログラムを覚えていて、読み込み直しても、別のページへ移っても、取り直さない。
 * 覚えられている URL と重ならないように、? のうしろを毎回変えて頼む。頼んだあとで src を元に戻すのは、
 * プログラムどうしが src を名前にして待ち合わせているため（戻しても、もう一度頼むことにはならない）。
 * 取り直すのは5回まで（0・2・4・8・16秒の間をあける）
 */
export const SCRIPT_RETRY = `addEventListener('error',function(event){
var failed=event.target
if(!failed||failed.tagName!=='SCRIPT'||!failed.src)return
var url=new URL(failed.src),count=Number(failed.dataset.retry||0)
if(url.origin!==location.origin||url.pathname.indexOf('/_next/static/')!==0||count>=5)return
setTimeout(function(){
var script=document.createElement('script')
script.async=true
script.dataset.retry=count+1
url.searchParams.set('retry',Date.now())
script.src=url
document.head.appendChild(script)
script.setAttribute('src',failed.getAttribute('src'))
},count&&1000*Math.pow(2,count))
},true)`
