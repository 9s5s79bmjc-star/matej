"""Additional international coaches for the separate Netherlands radar."""
import pathlib
import nizozemsko_snapshot as snapshot
snapshot.BASE=pathlib.Path('nizozemsko-novy-data')
snapshot.sources=[{'id':'nl-blablacar','name':'BlaBlaCar Bus – evropské dálkové a mezistátní autobusy','url':'https://drive.google.com/uc?export=download&id=1VXd01yQl2Mb67C9bkrx0P8sqNIL532_o','zone':'Europe/Amsterdam','license':'ODbL-1.0'}]
if __name__=='__main__':
    snapshot.run()
