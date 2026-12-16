import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const source = readFileSync(new URL('./miauboxd-share.js', import.meta.url), 'utf8');
function render(search) {
  const elements = new Map(['target','message','open','browser'].map(id=>[id,{hidden:true,textContent:''}]));
  vm.runInNewContext(source,{URLSearchParams,location:{search,hash:''},document:{getElementById:id=>elements.get(id)}});
  return elements;
}
test('profile and work preserve the public destination in the web link',()=>{
  for(const query of ['?u=clara_01','?w=tmdb%3Amovie%3A1170608&k=film&t=Duna%3A+Parte+Tr%C3%AAs']) {
    const browser=render(query).get('browser');
    assert.equal(browser.hidden,false);
    const url=new URL(browser.href);
    assert.equal(url.origin,'https://claralimasilva.github.io');
    assert.equal(url.pathname,'/Miauboxd/');
    assert.deepEqual([...url.searchParams],[...new URLSearchParams(query)]);
  }
});
test('invalid links do not expose browser or app actions',()=>{
  for(const query of ['?u=abc&u=def','?u=abc&token=secret','?w=rawg:1&k=film&t=Wrong']) {
    const elements=render(query);
    assert.equal(elements.get('browser').hidden,true);
    assert.equal(elements.get('open').hidden,true);
  }
});
