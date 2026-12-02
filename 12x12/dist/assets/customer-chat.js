(() => {
 if (window.__12x12TextChat) return;
 window.__12x12TextChat = true;

 // Start of Text (www.text.com) code
    window.__lc = window.__lc || {};
    window.__lc.organizationId = "e5773365-c9a3-47e0-b318-fd736b2c2d70";
    window.__lc.integration_name = "manual_onboarding";
    window.__lc.product_name = "text";
    ;(function(n,t,c){function i(n){return e._h?e._h.apply(null,n):e._q.push(n)}var e={_q:[],_h:null,_v:"2.0",on:function(){i(["on",c.call(arguments)])},once:function(){i(["once",c.call(arguments)])},off:function(){i(["off",c.call(arguments)])},get:function(){if(!e._h)throw new Error("[LiveChatWidget] You can't use getters before load.");return i(["get",c.call(arguments)])},call:function(){i(["call",c.call(arguments)])},init:function(){var n=t.createElement("script");n.async=!0,n.type="text/javascript",n.src="https://cdn.livechatinc.com/tracking.js",t.head.appendChild(n)}};!n.__lc.asyncInit&&e.init(),n.LiveChatWidget=n.LiveChatWidget||e}(window,document,[].slice))
 // End of Text code

 let ready = false;
 window.LiveChatWidget.once('ready', () => { ready = true; });

 // The link remains usable before the widget loads or if it is unavailable.
 document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-customer-chat]');
  if (!link || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !ready) return;

  try {
   window.LiveChatWidget.call('maximize');
   event.preventDefault();
  } catch {
   ready = false;
  }
 });
})();
