begin;
do $tests$
declare
  variant text;
  query text;
begin
  foreach query in array array['16kw','16 KW','16 k','۱۶ کیلووات','١٦ كيلو واط','١٦كيلووات','16 kiloWatts'] loop
    if solar_private.material_search_rank('16KW','0004','FULLMAX','بطارية',query) is distinct from 1 then
      raise exception '16KW exact query failed: %',query;
    end if;
  end loop;
  foreach variant in array array['بطارية داينس 16k','16k--HV','16KW/IP66/3PHASE','16KW/314AH'] loop
    if solar_private.material_search_rank(variant,'0074','FULLMAX','بطارية','١٦ كيلو') is null then
      raise exception '16KW model variant missing: %',variant;
    end if;
  end loop;
  foreach variant in array array['16KW','160KW','6.6KW','6.6KW/IP66/HYBRID','6KWH','66W'] loop
    if solar_private.material_search_rank(variant,'0067','FULLMAX','بطارية','٦ كيلو واط') is not null then
      raise exception 'incorrect numeric capacity for 6KW: %',variant;
    end if;
  end loop;
  if solar_private.material_search_rank('16KW','16KW-36','M','بطارية','6kw') is not null
    or solar_private.material_search_rank('6.6KW/IP66/HYBRID','0009','FULLMAX','انفيرتر','٦٫٦ كيلو فول ماكس HYB') is null
    or solar_private.material_search_rank('16KW/IP66/3PHASE','0017','FULLMAX','انفيرتر','IP 66 3 فيز ١٦ كيلوواط') is null
    or solar_private.material_search_rank('16KW/314AH','0051','FULLMAX','بطارية','بطاريات ٣١٤ امبير ساعة') is null
    or solar_private.material_search_rank('16KW/FELICTY','0014','M','بطارية','Felicity بطارية') is null
    or solar_private.material_search_rank('10KW/ALLINONE','0043','FULLMAX','All in One','ALL IN ONE') is null
    or solar_private.material_search_rank('640W','AB-600-P','M','ألواح','AB 600') is null
    or solar_private.material_search_rank('10KW','0003','FULLMAX','بطارية','10KW FELICITY') is not null then
    raise exception 'model, code or cross-field match failed';
  end if;
  if solar_private.material_search_rank('16KW/IP66/3PHASE','0017','FULLMAX','انفيرتر','٠٠١٧') is distinct from 0
    or (solar_private.material_search_rank('16k','90','','','16')<solar_private.material_search_rank('12.6KW','0016','','','16')) is not true
    or (solar_private.material_search_rank('16KW/IP66/3PHASE','0017','','','16kw')>solar_private.material_search_rank('16KW','0004','','','16kw')) is not true then
    raise exception 'ranking should favor exact codes, exact models and capacities';
  end if;
  foreach query in array array['','   ',' /%-_*'] loop
    if solar_private.material_search_rank('16KW','0016','FULLMAX','بطارية',query) is not null then
      raise exception 'empty query matched: %',query;
    end if;
  end loop;
  if has_function_privilege('anon','solar_private.material_search_rank(text,text,text,text,text)','execute')
    or has_function_privilege('authenticated','solar_private.material_search_key(text)','execute') then
    raise exception 'material search helpers must be private';
  end if;
end $tests$;
rollback;
