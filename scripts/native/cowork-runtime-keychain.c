#include <CoreFoundation/CoreFoundation.h>
#include <Security/Security.h>
#include <stdio.h>
#include <string.h>

#define MAX_SNAPSHOT_BYTES (128 * 1024)

/* This helper can replace/delete a snapshot but cannot read it. Values only
 * enter through a private stdin pipe, never argv, stdout, stderr or a file. */
int main(int argc, char **argv) {
    if (argc != 3 || strlen(argv[2]) != 64 ||
        strspn(argv[2], "0123456789abcdef") != 64) return 2;
    int remove = strcmp(argv[1], "remove") == 0;
    if (!remove && strcmp(argv[1], "store") != 0) return 2;

    UInt8 bytes[MAX_SNAPSHOT_BYTES + 1];
    size_t size = 0;
    if (!remove) {
        size = fread(bytes, 1, sizeof(bytes), stdin);
        if (ferror(stdin) || !size || size > MAX_SNAPSHOT_BYTES) {
            memset_s(bytes, sizeof(bytes), 0, sizeof(bytes));
            return 2;
        }
    }

    // The login keychain is intentionally used without a UI or a plaintext fallback.
    if (SecKeychainSetUserInteractionAllowed(false) != errSecSuccess) {
        memset_s(bytes, sizeof(bytes), 0, sizeof(bytes));
        return 1;
    }
    CFStringRef account = CFStringCreateWithCString(NULL, argv[2], kCFStringEncodingASCII);
    CFMutableDictionaryRef query = CFDictionaryCreateMutable(
        NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    OSStatus status = errSecParam;
    if (account && query) {
        CFDictionarySetValue(query, kSecClass, kSecClassGenericPassword);
        CFDictionarySetValue(query, kSecAttrService, CFSTR("com.vera.cowork.runtime-secrets.v1"));
        CFDictionarySetValue(query, kSecAttrAccount, account);
        if (remove) {
            status = SecItemDelete(query);
            if (status == errSecItemNotFound) status = errSecSuccess;
        } else {
            CFDataRef value = CFDataCreateWithBytesNoCopy(NULL, bytes, (CFIndex) size, kCFAllocatorNull);
            if (value) {
                // Update the item atomically, preserving the Keychain ACL.
                const void *keys[] = { kSecValueData };
                const void *values[] = { value };
                CFDictionaryRef update = CFDictionaryCreate(NULL, keys, values, 1,
                    &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
                if (update) {
                    status = SecItemUpdate(query, update);
                    if (status == errSecItemNotFound) {
                        CFDictionarySetValue(query, kSecValueData, value);
                        CFDictionarySetValue(query, kSecAttrLabel, CFSTR("Vera Cowork Runtime Secrets"));
                        status = SecItemAdd(query, NULL);
                    }
                    CFRelease(update);
                }
                CFRelease(value);
            }
        }
    }
    if (query) CFRelease(query);
    if (account) CFRelease(account);
    memset_s(bytes, sizeof(bytes), 0, sizeof(bytes));
    return status == errSecSuccess ? 0 : 1;
}
