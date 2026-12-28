/**
 * ページと一緒に来る、画面を動かすプログラム（JS）を取りそこねたら、間をあけて取り直すスクリプト。<head> にそのまま書く。
 * Safari は、先読み（preload）に失敗したプログラムを覚えていて、読み込み直しても、別のページへ移っても、取り直さない。
 * 覚えられている URL と重ならないように、? のうしろを毎回変えて頼む。頼んだあとで src を元に戻すのは、
 * プログラムどうしが src を名前にして待ち合わせているため（戻しても、もう一度頼むことにはならない）。
 * 取り直すのは5回まで（0・2・4・8・16秒の間をあける）。
 *
 * Next.js があとから頼むプログラムには、async が付かない。画面が動きだしたあとは Next.js がやり直し、だめなら失敗を画面に伝える。
 * ここで取り直すと、Next.js は失敗し終わった <script> を待ち続け、押しても何も起きなくなるので、手を出さない。
 * 反対に、画面が動きだすまでは、async の付かないもの（error.tsx の分など）も取り直し、取り直しが残っている失敗を Next.js に聞かせない。
 * 聞くと2回であきらめてしまい、そのあとに届いても画面が動かない。
 * 古いブラウザ用のもの（noModule）は、いまのブラウザが読みに行かず、結果も聞こえないので、数に入れない。
 * 動きだしたかは .slow-note で見分ける。ページのプログラムが全部そろうまで消えない（Suspense や loading.tsx を足すと、先に消えることがある）
 *
 * Chrome は、CSS が届くまでこのスクリプトを動かさない。その前の失敗は聞けないので、画面が動きださないまま
 * 読み込みが終わって3秒たったら、結果を聞いていないものを頼み直す（同じプログラムが2回届いても、動くのは1回）
 */
export const SCRIPT_RETRY = `(function(){
var heard=new Set()
function waiting(){
return !!document.querySelector('.slow-note')
}
function own(script){
return script&&script.tagName==='SCRIPT'&&!script.noModule&&(script.hasAttribute('async')||waiting())&&script.src.indexOf(location.origin+'/_next/static/')===0
}
function retry(failed){
var count=Number(failed.dataset.retry||0)
if(count>=5)return
setTimeout(function(){
var script=document.createElement('script'),url=new URL(failed.src)
script.setAttribute('async','')
script.dataset.retry=count+1
url.searchParams.set('retry',Date.now())
script.src=url
document.head.appendChild(script)
script.setAttribute('src',failed.getAttribute('src'))
},count&&1000*Math.pow(2,count))
}
document.addEventListener('load',function(event){
if(own(event.target))heard.add(event.target.src)
},true)
document.addEventListener('error',function(event){
if(!own(event.target))return
heard.add(event.target.src)
if(waiting()&&Number(event.target.dataset.retry||0)<5)event.stopImmediatePropagation()
retry(event.target)
},true)
addEventListener('load',function(){
setTimeout(function(){
if(!waiting())return
Array.from(document.scripts).forEach(function(script){
if(own(script)&&!heard.has(script.src))retry(script)
})
},3000)
})
})()`
