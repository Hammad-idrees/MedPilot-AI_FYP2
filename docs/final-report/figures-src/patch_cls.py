p='figs_structure.py'
s=open(p,encoding='utf8').read()
def sub(a,b):
    global s
    assert a in s, a
    s=s.replace(a,b,1)
sub('"AuthService / SessionService", ["login(email, password)"','"Auth / SessionService", ["login(email, password)"')
sub('"EncryptionExtension (Prisma)", ["encrypt on write','"EncryptionExtension", ["Prisma client extension", "encrypt on write')
sub('"<<interface>> KeyProvider", ["currentKeyId()", "getKey(keyId)", "blindIndexKey()"], C_DATA)','"KeyProvider", ["currentKeyId()", "getKey(keyId)", "blindIndexKey()"], C_DATA, stereo="<<interface>>")')
sub('"PrismaClient -> PostgreSQL", ["26 models"], C_DATA)','"PrismaClient", ["-> PostgreSQL", "26 models"], C_DATA)')
sub('c.text(345, 22, "Services call Prisma',
'''A(mid(b["auth"], "b"), mid(b["audit"], "t"), dashed=True, label="login outcomes", lpos=0.5, loff=(36, 0))
pa, pp = mid(b["audit"], "l"), mid(b["prisma"], "l")
c.poly([pa, (3, pa[1]), (3, pp[1]), pp], head=6, label="AuditLog rows", lpos=(3, (pa[1] + pp[1]) / 2 + 30), fs=5.5)
c.text(345, 22, "Services call Prisma''')
open(p,'w',encoding='utf8').write(s)
