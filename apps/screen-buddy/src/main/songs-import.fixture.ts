// Song files as ProPresenter and SongSelect write them. Public domain words; the CCLI numbers are made up.

/** Amazing Grace, John Newton, 1779. SongSelect text since 2023: the authors come before the number. */
export const SONGSELECT_TXT = `Amazing Grace


Verse 1
Amazing grace how sweet the sound
That saved a wretch like me
I once was lost but now am found
Was blind but now I see


Misc 1
(BRIDGE)
Through many dangers toils and snares
I have already come

John Newton | John P. Rees
CCLI Song #1234567
© Public Domain
For use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com
CCLI License #7654321
`

/** The same song in the older SongSelect text layout: number, authors, then copyright over two lines. */
export const SONGSELECT_OLD_TXT = `Amazing Grace

Verse 1
Amazing grace how sweet the sound
That saved a wretch like me

CCLI Song # 1234567
John Newton | John P. Rees
© 1779 First Publisher
Second Publisher
For use solely with the SongSelect Terms of Use.
CCLI License # 7654321`

/** Holy, Holy, Holy, Reginald Heber, 1826, as a SongSelect .usr file. */
export const SONGSELECT_USR = [
  '[File]', 'Type=SongSelect Import File', 'Version=3.0', '[S A2345678]', 'Title=Holy Holy Holy',
  'Author=Heber, Reginald | Dykes, John Bacchus', 'Copyright=Public Domain', 'Admin=', 'Themes=Trinity/tPraise', 'Keys=D',
  'Fields=Verse 1/tOther 1/tVerse 2',
  'Words=Holy holy holy/nLord God Almighty/n/t(PRE-CHORUS)/nEarly in the morning and/then/n/tAll the saints adore Thee/n/t', '',
].join('\r\n')

/** Two songs in one ProPresenter text file; blank lines are its slide breaks. */
export const PROPRESENTER_TXT = `Title: Doxology
Artist: Thomas Ken
Copyright: Public Domain

Verse 1
Praise God from whom all blessings flow
Praise Him all creatures here below
Praise Him above

Ye heavenly host
Praise Father Son and Holy Ghost

Vamp
Amen

Verse 1

Title: Blest Be the Tie
Chorus
Blest be the tie that binds
`
