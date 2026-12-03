"""Verify the approved public projection using only the pinned public key."""
import base64,time
from cryptography.exceptions import InvalidSignature
import wire_adapter as W
SCHEMA='florida-signal-signed-publication/1.0'

def verify_envelope(envelope,public_key,*,now=None,minimum_generation=0):
    now=int(time.time() if now is None else now)
    if set(envelope)!={'payload','signature'}: raise ValueError('Invalid signed envelope')
    p=envelope['payload']
    if set(p)!={'schema_version','issued_at','expires_at','publication'} or p['schema_version']!=SCHEMA: raise ValueError('Unknown signing schema')
    if type(p['issued_at']) is not int or type(p['expires_at']) is not int or p['issued_at']>now+30 or p['expires_at']<now or p['expires_at']-p['issued_at']!=600: raise ValueError('Expired or future publication')
    try:
        public_key.verify(base64.b64decode(envelope['signature'],validate=True),W.canonical(p))
    except (ValueError,InvalidSignature,TypeError): raise ValueError('Invalid publication signature') from None
    data=p['publication']
    if set(data)!={'schema_version','generation','articles','manifest_hash'} or data['schema_version']!='florida-signal-publication/1.0': raise ValueError('Invalid public projection')
    if type(data['generation']) is not int or data['generation']<minimum_generation: raise ValueError('Stale publication generation')
    if W.digest(data['articles'])!=data['manifest_hash']: raise ValueError('Manifest mismatch')
    ids=[a['article_id'] for a in data['articles']]
    if len(ids)!=len(set(ids)): raise ValueError('Duplicate article identity')
    return data
