import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Enumeration;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

/**
 * 重打包 APK：
 * 1. 把 Windows 反斜杠路径统一成 /；
 * 2. resources.arsc 必须 STORED（不压缩），否则 Android 11+ 拒绝安装；
 * 3. 写入 classes.dex。
 */
public class Repack {
    public static void main(String[] args) throws Exception {
        String in = args[0], dex = args[1], out = args[2];
        ZipFile zin = new ZipFile(in);
        ZipOutputStream zout = new ZipOutputStream(new FileOutputStream(out));
        byte[] buf = new byte[65536];

        Enumeration<? extends ZipEntry> en = zin.entries();
        while (en.hasMoreElements()) {
            ZipEntry e = en.nextElement();
            String name = e.getName().replace('\\', '/');
            if (name.endsWith("/")) continue;

            if (name.equals("resources.arsc")) {
                byte[] data = readAll(zin.getInputStream(e));
                CRC32 crc = new CRC32();
                crc.update(data);
                ZipEntry ne = new ZipEntry(name);
                ne.setMethod(ZipEntry.STORED);
                ne.setSize(data.length);
                ne.setCompressedSize(data.length);
                ne.setCrc(crc.getValue());
                ne.setTime(e.getTime());
                zout.putNextEntry(ne);
                zout.write(data);
                zout.closeEntry();
            } else {
                ZipEntry ne = new ZipEntry(name);
                ne.setMethod(ZipEntry.DEFLATED);
                ne.setTime(e.getTime());
                zout.putNextEntry(ne);
                InputStream is = zin.getInputStream(e);
                int r;
                while ((r = is.read(buf)) > 0) zout.write(buf, 0, r);
                is.close();
                zout.closeEntry();
            }
        }

        ZipEntry de = new ZipEntry("classes.dex");
        de.setMethod(ZipEntry.DEFLATED);
        zout.putNextEntry(de);
        FileInputStream fi = new FileInputStream(new File(dex));
        int r;
        while ((r = fi.read(buf)) > 0) zout.write(buf, 0, r);
        fi.close();
        zout.closeEntry();

        zout.close();
        zin.close();
        System.out.println("repack ok -> " + out);
    }

    private static byte[] readAll(InputStream is) throws Exception {
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[65536];
        int r;
        while ((r = is.read(b)) > 0) bo.write(b, 0, r);
        is.close();
        return bo.toByteArray();
    }
}
