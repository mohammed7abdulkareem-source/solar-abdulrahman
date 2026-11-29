-- Only the authorized material search uses these helpers. Quantities and prices
-- are deliberately absent from the inputs to the matcher.
create function solar_private.material_search_key(value text)
returns text language plpgsql immutable parallel safe set search_path='' as $$
declare
  key text := translate(solar_private.quick_search_key(value),'ةڤکی','هفكي');
begin
  -- Preserve decimals as part of a capacity, and separate slash/hyphen model segments.
  key := regexp_replace(key,'([0-9])[٫،,]([0-9])','\1.\2','g');
  key := regexp_replace(key,'[^[:alnum:]ء-ي.]+',' ','g');
  key := regexp_replace(key,'(?<![0-9])[.]|[.](?![0-9])',' ','g');
  -- The local catalogue uses both "16k" and "16KW". Keep watts, volts,
  -- amp-hours, and kWh distinct; the numeric portion remains part of the token.
  key := regexp_replace(key,'([0-9]) *(?:كيلو *(?:واط|وات) *ساعه|k *w *h|kilowatt *hours?)\M','\1kwh','g');
  key := regexp_replace(key,'([0-9]) *(?:كيلو *(?:واط|وات)|كيلو|كيلوواطات|k *w|kwatts?|kilowatts?|k)\M','\1kw','g');
  key := regexp_replace(key,'([0-9]) *(?:واط|وات|watts?|w)\M','\1w','g');
  key := regexp_replace(key,'([0-9]) *(?:امبير *ساعه|a *h)\M','\1ah','g');
  key := regexp_replace(key,'([0-9]) *(?:فولت|volts?|v)\M','\1v','g');
  key := regexp_replace(key,'\mip +([0-9]+)','ip\1','g');
  key := regexp_replace(key,'([0-9]) *(?:فيز|فاز|phases?)\M','\1phase','g');
  key := regexp_replace(key,'\m(?:all *in *one|اول *ان *ون)\M','allinone','g');
  key := regexp_replace(key,'\m(?:full *max|فول *ماكس)\M','fullmax','g');
  key := regexp_replace(key,'\m(?:felicty|فلستي|فليسيتي)\M','felicity','g');
  key := regexp_replace(key,'\m(?:ديا|ديي)\M','deye','g');
  key := regexp_replace(key,'\m(?:ال)?(?:بطاريه|بطاريات|battery|batteries)\M','بطاريه','g');
  key := regexp_replace(key,'\m(?:ال)?(?:انف[ي]?رتر(?:ات)?|inverters?)\M','انفيرتر','g');
  key := regexp_replace(key,'\m(?:ال)?(?:الواح|لوح|panels?)\M','الواح','g');
  return btrim(regexp_replace(key,' +',' ','g'));
end;
$$;

create function solar_private.material_search_rank(material_name text,material_code text,brand text,category text,search_term text)
returns integer language plpgsql immutable parallel safe set search_path='' as $$
declare
  needle text := solar_private.material_search_key(search_term);
  model text := solar_private.material_search_key(material_name);
  code text := solar_private.material_search_key(material_code);
  labels text := solar_private.material_search_key(concat_ws(' ',brand,category));
  words text[];
  term text;
  score integer := 0;
  code_fragment integer;
begin
  if needle='' then return null; end if;
  if code=needle then return 0; end if;
  if model=needle then return 1; end if;
  if left(model,length(needle)+1)=needle||' ' then return 3; end if;
  if code<>'' and needle !~ '^[0-9]+([.][0-9]+)?[a-z]+$'
    and strpos(replace(code,' ',''),replace(needle,' ',''))>0 then
    -- An unpadded numeric fragment may also be a capacity, so show the
    -- matching models ahead of incidental digits in a four-digit item code.
    code_fragment := case when needle ~ '^[1-9][0-9]*$' then 80 else 4 end;
  end if;

  words := string_to_array(concat_ws(' ',model,code,labels),' ');
  foreach term in array string_to_array(needle,' ') loop
    if term=any(words) then continue; end if;
    if term ~ '^[0-9]' then
      -- A numeric query can find 16KW or 16M, but 6KW cannot match 16KW,
      -- 6.6KW or 160KW. A suffix digit cannot be borrowed from another field.
      if term ~ '^[0-9]+([.][0-9]+)?$' and exists (
        select 1 from unnest(words) as w(word)
        where left(word,length(term))=term
          and substring(word from length(term)+1 for 1) ~ '[[:alpha:]]'
      ) then score := score+2;
      else return code_fragment; end if;
    elsif strpos(model,term)>0 then score := score+1;
    elsif strpos(code,term)>0 or strpos(labels,term)>0 then score := score+3;
    else return code_fragment; end if;
  end loop;
  return least(10+score,code_fragment);
end;
$$;

revoke all on function solar_private.material_search_key(text),
  solar_private.material_search_rank(text,text,text,text,text) from public,anon,authenticated;
