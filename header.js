/* ===== HEADER =====
   Change the top bar and the big banner here. It updates every page.
*/
var HEADER = {
  name: "sunnybasin",                       /* top left and big title */
  logo: "assets/02-53de2ebc.png",           /* small picture in the top bar */
  avatar: "assets/02-53de2ebc.png",         /* big picture in the banner */
  avatarAlt: "pixel art avatar",            /* describes the big picture */
  words: ["maker", "composer", "artificer"],/* the typing words under your name */

  /* top bar links. page matches <body data-page="..."> so the current one is highlighted */
  links: [
    { label: "home",     url: "index.html",    page: "home" },
    { label: "about",    url: "about.html",    page: "about" },
    { label: "projects", url: "projects.html", page: "projects" },
    { label: "contact",  url: "contact.html",  page: "contact" }
  ]
};

/* ---- you don't need to edit below this line ---- */
(function(){
  var logo = document.querySelector('.logo');
  if (logo) {
    var pic = logo.querySelector('img');
    pic.src = HEADER.logo;
    logo.textContent = '';
    logo.append(pic, HEADER.name);
  }
  var title = document.querySelector('.hero h1');
  if (title) title.textContent = HEADER.name;

  var avatar = document.querySelector('#avatar img');
  if (avatar) { avatar.src = HEADER.avatar; avatar.alt = HEADER.avatarAlt; }

  var menu = document.getElementById('menu');
  if (menu) {
    menu.textContent = '';
    HEADER.links.forEach(function(l){
      var a = document.createElement('a');
      a.className = l.page === document.body.dataset.page ? 'l on' : 'l';
      a.href = l.url;
      a.dataset.p = l.page;
      a.textContent = l.label;
      menu.appendChild(a);
    });
  }
})();
