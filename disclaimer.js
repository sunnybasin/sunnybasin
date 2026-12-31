/* ===== DISCLAIMER PAGE =====
   Edit the text below, then save. Each line in "paragraphs" is one paragraph.
   Put quotes around each paragraph and a comma after it (except the last one).
   To remove the picture, delete the whole IMAGE block or set file to "".
*/
var DISCLAIMER = {
  title: "Disclaimer",
  paragraphs: [
    "i'm still learning html, css and javascript, and i'm only semi-proficient in luau. because of that, i got help from claude to code this website. the ideas, the content and the direction are mine. due to my lack of knowledge, i asked claude to help me code.",
    "In my personal opinion, AI should be used as a tool to learn. recently i've seen an influx of ai generated things that are only there for the profit or the result rather than the learning process. unfortunatly, i've accidentally fallen down that rabbithole before. but it is way better to learn rather than to use.",
    "AI should never replace creativity. if i could i would hire someone else and i understand that it is 100% better to learn it yourself.. but i must admit im lazy. however all the art, music, etc on my website is human-made. i would never cause AI to replace fine arts.",
    "thank you for visiting. i am slowly phasing out of the AI-dependant phase and replacing things in this website."
  ],
  image: {
    file: "assets/12-giggles.jpg",
    alt: "are we deadass",
    caption: "«are we deadass»"
  }
};

/* ---- you don't need to edit below this line ---- */
(function(){
  var box=document.getElementById('note'),t=document.getElementById('dtitle');
  if(!box||typeof DISCLAIMER==='undefined')return;
  if(t&&DISCLAIMER.title)t.textContent=DISCLAIMER.title;
  box.textContent='';
  DISCLAIMER.paragraphs.forEach(function(s,i,a){var p=document.createElement('p');p.textContent=s;if(i===a.length-1&&!(DISCLAIMER.image&&DISCLAIMER.image.file))p.style.margin='0';box.appendChild(p)});
  var im=DISCLAIMER.image;
  if(im&&im.file){
    var f=document.createElement('figure');f.style.cssText='margin:8px 0 0;text-align:center';
    var i=document.createElement('img');i.src=im.file;i.alt=im.alt||'';i.style.cssText='display:block;margin:0 auto;width:100%;max-width:340px;border:2px solid var(--ink);box-shadow:5px 5px 0 var(--ink)';
    f.appendChild(i);
    if(im.caption){var c=document.createElement('figcaption');c.textContent=im.caption;c.style.cssText='margin-top:12px;font:500 13px "Pixelify Sans",monospace;color:var(--muted)';f.appendChild(c)}
    box.appendChild(f)}
})();
