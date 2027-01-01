/* ===== ART SPOTS =====
   How to add art:
     1) put your picture in the assets/ folder
     2) find the spot below and type its path in "file", like "assets/my-drawing.png"
     3) describe the picture in "alt" (screen readers read this out loud)
*/
var ART = {
  showEmpty: true,   /* true = show dashed boxes where art can go. false = hide empty spots from visitors */

  /* page: which page it shows on ("all" = every page)
     spot: which existing part of the page it goes inside
     width: biggest width in pixels */
  slots: [
    { name: "top of page", page: "all",        spot: ".hero .wrap",          width: 200, file: "", alt: "" },
    { name: "footer",      page: "all",        spot: "footer",               width: 160, file: "", alt: "" },
    { name: "under photo", page: "home",       spot: "#about .side",         width: 360, file: "", alt: "" },
    { name: "projects",    page: "home",       spot: "#projects .wrap",      width: 600, file: "", alt: "" },
    { name: "under chips", page: "about",      spot: "#about .side",         width: 360, file: "", alt: "" },
    { name: "more about",  page: "about",      spot: "#more-about .wrap",    width: 600, file: "", alt: "" },
    { name: "gallery end", page: "projects",   spot: "#projects .wrap",      width: 600, file: "", alt: "" },
    { name: "by the form", page: "contact",    spot: "#message .side",       width: 360, file: "", alt: "" },
    { name: "disclaimer",  page: "disclaimer", spot: "#disclaimer .wrap",    width: 720, file: "assets/07-96f7d783.png", alt: "" }
  ]
};

/* ---- you don't need to edit below this line ---- */
(function(){
  var css = document.createElement('style');
  css.textContent =
    '.art-slot{width:100%;margin:24px auto 0;text-align:center}' +
    '.art-slot img{display:block;width:100%;height:auto}' +
    '.art-empty{border:2px dashed var(--muted);padding:28px 12px;color:var(--muted);font:500 13px "Pixelify Sans",monospace}' +
    '.hero .art-slot{margin:0 0 0 auto}' +            /* push to the right of your name */
    'footer .art-slot{margin:0 auto 16px}' +
    '.contact .art-slot{grid-column:1/-1}';
  document.head.appendChild(css);

  var page = document.body.dataset.page;
  ART.slots.forEach(function(s){
    if (s.page !== 'all' && s.page !== page) return;   /* wrong page */
    if (!s.file && !ART.showEmpty) return;             /* empty and hidden */
    var parent = document.querySelector(s.spot);
    if (!parent) return;                               /* spot not found */

    var box = document.createElement('div');
    box.className = 'art-slot';
    box.style.maxWidth = s.width + 'px';

    if (s.file) {
      var img = document.createElement('img');
      img.src = s.file;
      img.alt = s.alt;
      box.appendChild(img);
    } else {
      box.className += ' art-empty';
      box.textContent = 'art spot: ' + s.name;
    }

    if (parent.tagName === 'FOOTER') parent.prepend(box);
    else parent.appendChild(box);
  });
})();
