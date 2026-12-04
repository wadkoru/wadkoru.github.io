// Статична копія без сервера: відповідає на /api/* з файлів, зміни не приймає.
;(function () {
  var realFetch = window.fetch.bind(window)
  var cache = {}
  function load(name) {
    return (cache[name] =
      cache[name] || realFetch('/_data/' + name + '.json').then(function (r) { return r.json() }))
  }
  function json(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  function has(text, q) {
    return String(text || '').toLowerCase().indexOf(q) !== -1
  }
  function dayItem(list) {
    return list.length ? list[Math.floor(Date.now() / 86400000) % list.length] : null
  }

  function plants(p) {
    return load('plants').then(function (all) {
      var q = (p.get('q') || '').trim().toLowerCase()
      var ev = p.get('evidence')
      var found = all.filter(function (x) {
        var n = x.pubmedCount
        if (p.get('category') && x.category !== p.get('category')) return false
        if (p.get('system') && x.systems.indexOf(p.get('system')) === -1) return false
        if (p.get('compound') && x.chemicals.indexOf(p.get('compound')) === -1) return false
        if (ev === '0-5' && !(n < 5)) return false
        if (ev === '5-20' && !(n >= 5 && n < 20)) return false
        if (ev === '20+' && !(n >= 20)) return false
        return !q || [x.name, x.latinName, x.family, x.excerpt].concat(x.chemicals, x.tags)
          .some(function (v) { return has(v, q) })
      })
      var page = Math.max(1, Number(p.get('page') || 1))
      return json({
        plants: found.slice((page - 1) * 30, page * 30),
        total: found.length,
        pages: Math.ceil(found.length / 30),
        page: page,
      })
    })
  }

  function similarPlants(slug) {
    return load('plants').then(function (all) {
      var me = all.find(function (x) { return x.slug === slug })
      if (!me) return json([])
      function overlap(a, b) { return a.filter(function (v) { return b.indexOf(v) !== -1 }).length }
      var scored = all
        .filter(function (x) { return x.slug !== slug })
        .map(function (x) {
          var score = overlap(x.chemicals, me.chemicals) * 2 + overlap(x.tags, me.tags) +
            (x.category === me.category ? 1 : 0)
          return Object.assign({}, x, { score: score })
        })
        .filter(function (x) { return x.score > 0 })
        .sort(function (a, b) { return b.score - a.score })
      return json(scored.slice(0, 4))
    })
  }

  function protocols(p) {
    return load('protocols').then(function (all) {
      var q = (p.get('q') || '').trim().toLowerCase()
      return json(all.filter(function (x) {
        if (p.get('system') && x.system !== p.get('system')) return false
        if (p.get('status') && x.status !== p.get('status')) return false
        if (Number(p.get('minReviews') || 0) > x.reviewCount) return false
        return q.length < 2 || has(x.title, q) || has(x.description, q) ||
          x.tags.indexOf(q) !== -1 || x.keywords.indexOf(q) !== -1
      }))
    })
  }

  function api(url, method) {
    var path = url.pathname
    var p = url.searchParams
    var m
    if (path === '/api/consent' || path === '/api/track' || /\/view$/.test(path) ||
        path === '/api/encyclopedia/history') return Promise.resolve(json({ ok: true }))
    if ((m = path.match(/^\/api\/protocols\/([^/]+)\/download$/)))
      return load('downloads').then(function (files) {
        var key = (p.get('format') || 'pdf') + '-' + (p.get('lang') || 'ua')
        var file = (files[m[1]] || {})[key]
        return file ? realFetch(encodeURI(file)) : json({ error: 'Файл недоступний' }, 404)
      })
    if (method !== 'GET')
      return Promise.resolve(json({ error: 'Це версія лише для перегляду' }, 403))
    if (path === '/api/auth/session') return Promise.resolve(json({}))
    if (path === '/api/encyclopedia') return plants(p)
    if (path === '/api/encyclopedia/random')
      return load('plants').then(function (a) {
        return json({ slug: a[Math.floor(Math.random() * a.length)].slug })
      })
    if (path === '/api/encyclopedia/plant-of-day')
      return load('plants').then(function (a) { return json(dayItem(a)) })
    if (path === '/api/encyclopedia/compare')
      return Promise.all(p.getAll('slug').map(function (s) {
        return load('compare/' + encodeURIComponent(s))
      })).then(json)
    if ((m = path.match(/^\/api\/encyclopedia\/([^/]+)\/similar$/)))
      return similarPlants(decodeURIComponent(m[1]))
    if (path === '/api/protocols') return protocols(p)
    if (path === '/api/protocols/random')
      return load('protocols').then(function (a) { return json(dayItem(a)) })
    if (/^\/api\/protocols\/(reviews|[^/]+\/(similar|versions))$/.test(path))
      return Promise.resolve(json([]))
    return Promise.resolve(json({ error: 'Недоступно у версії для перегляду' }, 404))
  }

  window.fetch = function (input, init) {
    var req = typeof input === 'string' || input instanceof URL ? null : input
    var url = new URL(req ? req.url : input, location.href)
    var method = String((init && init.method) || (req && req.method) || 'GET').toUpperCase()
    if (url.origin === location.origin) {
      if (url.pathname.indexOf('/api/') === 0) return api(url, method)
      // Next питає RSC-дані; без сервера відмовляємо, і він відкриває звичайну сторінку
      var headers = new Headers((init && init.headers) || (req && req.headers) || {})
      if (headers.get('RSC')) return Promise.resolve(new Response('', { status: 404 }))
    }
    return realFetch(input, init)
  }

  if (navigator.serviceWorker) {
    navigator.serviceWorker.register = function () { return new Promise(function () {}) }
  }
})()
